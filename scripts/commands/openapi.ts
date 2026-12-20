import * as Arr from "effect/Array"
import * as Argument from "effect/cli/Argument"
import * as Command from "effect/cli/Command"
import * as Console from "effect/Console"
import * as DateTime from "effect/DateTime"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientResponse from "effect/http/HttpClientResponse"
import * as Schema from "effect/Schema"
import * as SchemaAST from "effect/SchemaAST"

import { CheckFailed, SetupError, ToolFailed } from "../errors.ts"

// The pinned OpenAPI contracts of the indexers ensforge ships adapters for, and the sdk's wire Schemas checked
// against them.

const folder = "packages/sdk/test/fixtures/indexer/openapi"

/** The indexers, with the live spec each snapshot is taken from and the other hosts compared with it. */
export const indexers = {
  bigname: ["https://api.bigname.sh/openapi.json", "https://sepolia.api.bigname.sh/openapi.json"],
  goldsky: ["https://ens-api.goldsky.com/openapi.json"]
} as const

/** An indexer with a snapshot. */
export type Id = keyof typeof indexers

const ids: ReadonlyArray<Id> = ["bigname", "goldsky"]

/** The parts of an OpenAPI document the check reads. */
export const Spec = Schema.Struct({
  info: Schema.optionalKey(
    Schema.Struct({ version: Schema.optionalKey(Schema.String), "x-build-sha": Schema.optionalKey(Schema.String) })
  ),
  components: Schema.Struct({
    schemas: Schema.Record(
      Schema.String,
      Schema.Struct({ properties: Schema.optionalKey(Schema.Record(Schema.String, Schema.Unknown)) })
    )
  })
})

/** An OpenAPI document, as the check reads it. */
export type Spec = typeof Spec.Type

const decodeSpec = Schema.decodeUnknownEffect(Schema.fromJsonString(Spec))

/**
 * The fields each wire Schema decodes, by the OpenAPI component its `identifier` annotation names. Every Struct
 * reachable from `schemas` counts, through unions (optional and nullable fields), arrays, records and transformations.
 */
export const componentFields = (
  schemas: ReadonlyArray<Schema.Top>
): Readonly<Record<string, ReadonlyArray<string>>> => {
  const fields: Record<string, ReadonlyArray<string>> = {}
  const seen = new Set<SchemaAST.AST>()

  const visit = (ast: SchemaAST.AST): void => {
    if (seen.has(ast)) return
    seen.add(ast)

    if (SchemaAST.isObjects(ast)) {
      const identifier = SchemaAST.resolveIdentifier(ast)
      if (identifier !== undefined) {
        fields[identifier] = Arr.map(ast.propertySignatures, (property) => String(property.name))
      }
      for (const property of ast.propertySignatures) visit(property.type)
      for (const index of ast.indexSignatures) visit(index.type)
    } else if (SchemaAST.isUnion(ast)) {
      for (const member of ast.types) visit(member)
    } else if (SchemaAST.isArrays(ast)) {
      for (const element of [...ast.elements, ...ast.rest]) visit(element)
    } else if (SchemaAST.isDeclaration(ast)) {
      for (const parameter of ast.typeParameters) visit(parameter)
    } else if (SchemaAST.isSuspend(ast)) {
      visit(ast.thunk())
    }
  }
  for (const schema of schemas) visit(schema.ast)

  return fields
}

// The sdk's wire modules. Its package exports hide `internal/`, so they are loaded by path.
const wireModules = ["common", "names", "other"]

/** Every exported wire Schema of the sdk. */
export const wireSchemas = Effect.fn("openapi.wireSchemas")(function*() {
  const modules = yield* Effect.forEach(wireModules, (name) =>
    Effect.tryPromise({
      try: (): Promise<Record<string, unknown>> =>
        import(new URL(`../../packages/sdk/src/internal/indexer/wire/${name}.ts`, import.meta.url).href),
      catch: (cause) => SetupError.make({ message: `the sdk's wire module ${name}: ${cause}` })
    }))

  return Arr.filter(Arr.flatMap(modules, (module) => Object.values(module)), Schema.isSchema)
})

// Goldsky names some components differently. It composes RegistryLabel (`allOf`), has no `/resolvers` route and
// reports no resolution protocol per network, so those are not compared.
const goldskyAliases: Readonly<Record<string, string>> = {
  EnsV1: "EnsV1Facts",
  Namespace: "NamespaceData",
  PermissionRow: "Permission",
  LinkEvent: "EventPosition",
  GrantEvent: "EventPosition"
}
const goldskySkipped: ReadonlyArray<string> = ["RegistryLabel", "RoleHolderResolver", "NamespaceResolution"]

/** One field or component the spec does not declare. */
export interface Finding {
  /** Whether it fails the check: bigname defines the contract, and Goldsky may leave fields out. */
  readonly fatal: boolean
  readonly line: string
}

/**
 * The decoded fields `spec` does not declare. A missing component fails; a missing field fails for bigname and is a
 * note for Goldsky, whose missing fields decode as absent.
 */
export const missingFields = (
  id: Id,
  spec: Spec,
  fields: Readonly<Record<string, ReadonlyArray<string>>>
): ReadonlyArray<Finding> =>
  Arr.flatMap(Object.entries(fields), ([component, names]) => {
    if (id === "goldsky" && goldskySkipped.includes(component)) return []

    const name = id === "goldsky" ? goldskyAliases[component] ?? component : component
    const declared = spec.components.schemas[name]?.properties
    if (declared === undefined) return [{ fatal: true, line: `${id}: component ${name} is missing` }]

    return Arr.map(
      Arr.filter(names, (field) => !(field in declared)),
      (field) => ({ fatal: id === "bigname", line: `${id}: ${name}.${field} is missing` })
    )
  })

const sha256 = (text: string) =>
  Effect.promise(async () => {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))

    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("")
  })

const fetchSpec = Effect.fn("openapi.fetchSpec")(function*(url: string) {
  const text = yield* HttpClient.get(url).pipe(
    Effect.flatMap(HttpClientResponse.filterStatusOk),
    Effect.flatMap((response) => response.text),
    Effect.mapError((cause) => ToolFailed.make({ tool: `fetch ${url}`, output: String(cause) }))
  )
  const spec = yield* Effect.mapError(decodeSpec(text), (cause) => SetupError.make({ message: `${url}: ${cause}` }))

  return { text, spec }
})

const refresh = Effect.fn("openapi.refresh")(function*() {
  const fs = yield* FileSystem.FileSystem
  const metadata: Record<string, unknown> = {}

  for (const id of ids) {
    const [url, ...others] = indexers[id]
    const primary = yield* fetchSpec(url)
    for (const other of others) {
      const { spec } = yield* fetchSpec(other)
      // bigname's Sepolia host can run another build than mainnet's.
      if (
        Arr.join(Object.keys(primary.spec.components.schemas), ",") !==
          Arr.join(Object.keys(spec.components.schemas), ",")
      ) {
        yield* Console.warn(`${id}: ${other} declares other components than ${url}`)
      }
    }

    // The snapshot keeps the whole document, formatted, and its hash pins the file as written.
    const text = `${JSON.stringify(JSON.parse(primary.text), null, 2)}\n`
    yield* fs.writeFileString(`${folder}/${id}.json`, text)
    metadata[id] = {
      url,
      version: primary.spec.info?.version ?? null,
      build: primary.spec.info?.["x-build-sha"] ?? null,
      sha256: yield* sha256(text),
      retrievedAt: DateTime.formatIso(yield* DateTime.now)
    }
  }
  yield* fs.writeFileString(`${folder}/metadata.json`, `${JSON.stringify(metadata, null, 2)}\n`)

  yield* Console.log(`openapi: snapshots written to ${folder}; review the diff, then run check`)
}, Effect.catchTag("PlatformError", (cause) => SetupError.make({ message: String(cause) })))

/** The decoded fields the specs do not declare: the snapshots, or the live specs with `live`. */
export const specFindings = Effect.fn("openapi.specFindings")(function*(live: boolean) {
  const fs = yield* FileSystem.FileSystem
  const fields = componentFields(yield* wireSchemas())

  const findings: Array<Finding> = []
  for (const id of ids) {
    const spec = live
      ? (yield* fetchSpec(indexers[id][0])).spec
      : yield* fs.readFileString(`${folder}/${id}.json`).pipe(
        Effect.flatMap(decodeSpec),
        Effect.mapError((cause) => SetupError.make({ message: `${folder}/${id}.json: ${cause}` }))
      )
    findings.push(...missingFields(id, spec, fields))
  }

  return { components: Object.keys(fields).length, findings }
})

const check = Effect.fn("openapi.check")(function*(live: boolean) {
  const { components, findings } = yield* specFindings(live)

  for (const { line } of findings.filter(({ fatal }) => !fatal)) yield* Console.log(`note: ${line}`)
  const problems = findings.filter(({ fatal }) => fatal).map(({ line }) => line)
  if (problems.length > 0) return yield* CheckFailed.make({ check: "openapi", problems })

  yield* Console.log(`openapi: ok (${components} components, ${live ? "live specs" : "snapshots"})`)
})

/** `openapi check | drift | refresh`: the indexer wire Schemas against the pinned or live OpenAPI specs. */
export const openapi = Command.make(
  "openapi",
  {
    mode: Argument.Literals("mode", ["check", "drift", "refresh"]).pipe(
      Argument.withDescription("check (the snapshots, offline), drift (the live specs) or refresh (write snapshots)")
    )
  },
  ({ mode }) => mode === "refresh" ? refresh() : check(mode === "drift")
).pipe(Command.withDescription("Check the indexer wire Schemas against the indexers' OpenAPI specs"))
