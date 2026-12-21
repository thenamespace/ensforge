import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Path from "effect/Path"
import * as Schema from "effect/Schema"
import { type Abi, BaseError, createPublicClient, type Hex, http, isHex } from "viem"

import { Upstream } from "../contracts/fetch.ts"
import { repositories } from "../contracts/sources.ts"
import { SetupError } from "../errors.ts"
import { compile, type CompilerVersion } from "./compile.ts"
import type { Source } from "./Source.ts"

/** A committed artifact: creation code (runtime code for `runtime` sources), ABI and where both came from. */
export interface Artifact {
  readonly abi: Abi
  readonly bytecode: Hex
  readonly source: Source & { readonly commit?: string }
}

const Hex = Schema.String.pipe(Schema.refine((value): value is Hex => isHex(value)))

const Record = Schema.fromJsonString(
  Schema.Struct({ abi: Schema.Array(Schema.Unknown), bytecode: Schema.optionalKey(Hex) })
)

const BuildInfo = Schema.fromJsonString(Schema.Struct({
  solcVersion: Schema.Literals(["0.8.25", "0.8.27"]),
  input: Schema.Struct({
    language: Schema.Literal("Solidity"),
    sources: Schema.Record(Schema.String, Schema.Struct({ content: Schema.String })),
    settings: Schema.Record(Schema.String, Schema.Unknown)
  })
}))

const SourcifyContract = Schema.Struct({
  match: Schema.NullOr(Schema.String),
  abi: Schema.Array(Schema.Unknown),
  creationBytecode: Schema.Struct({ recompiledBytecode: Hex })
})

const Committed = Schema.fromJsonString(Schema.Struct({ bytecode: Hex }))

/** The options of {@link deriveArtifacts}. */
export interface DeriveOptions {
  readonly sources: { readonly [name: string]: Source }
  /** ensforge's own contracts (`local` sources). */
  readonly contracts: string
  /** The committed artifacts, whose code `runtime` sources keep without an RPC URL. */
  readonly artifacts: string
  /** An Ethereum mainnet RPC URL, for `runtime` sources. */
  readonly mainnetRpcUrl: Option.Option<string>
}

/** Re-derives every artifact from its pinned source. Contracts of the same build compile in one solc run. */
export const deriveArtifacts = Effect.fn("deriveArtifacts")(function*(options: DeriveOptions) {
  const fs = yield* FileSystem.FileSystem
  const path = yield* Path.Path
  const upstream = yield* Upstream

  const entries = Object.entries(options.sources)
  const derived = new Map<string, Artifact>()
  const failed = (name: string, message: string) => SetupError.make({ message: `${name}: ${message}` })
  const decode = <S extends Schema.Decoder<unknown>>(schema: S, name: string) => (text: string) =>
    Schema.decodeUnknownEffect(schema)(text).pipe(Effect.mapError((cause) => failed(name, String(cause))))
  const readLocal = (file: string) =>
    fs.readFileString(path.join(options.contracts, file)).pipe(Effect.mapError((cause) => failed(file, String(cause))))

  for (const [name, source] of entries) {
    if (source.kind !== "deployment") continue

    const record = yield* upstream.file(source.repository, source.file).pipe(Effect.flatMap(decode(Record, name)))
    if (record.bytecode === undefined || record.bytecode === "0x") {
      return yield* failed(name, `${source.file} has no bytecode`)
    }
    derived.set(name, {
      abi: record.abi as Abi,
      bytecode: record.bytecode,
      source: { ...source, commit: repositories[source.repository].commit }
    })
  }

  const builds = Arr.groupBy(
    entries.flatMap(([name, source]) => source.kind === "build" ? [{ name, source }] : []),
    ({ source }) => `${source.repository}:${source.buildInfo}`
  )
  for (const group of Object.values(builds)) {
    const { repository, buildInfo: buildInfoFile } = group[0].source
    const buildInfo = yield* upstream.file(repository, buildInfoFile).pipe(
      Effect.flatMap(decode(BuildInfo, buildInfoFile))
    )

    const added: { [sourceName: string]: { readonly content: string } } = {}
    for (const { source } of group) {
      for (const [sourceName, file] of Object.entries(source.add ?? {})) {
        added[sourceName] = { content: yield* upstream.file(repository, file) }
      }
      for (const [sourceName, file] of Object.entries(source.local ?? {})) {
        added[sourceName] = { content: yield* readLocal(file) }
      }
    }

    const compiled = yield* compile(
      buildInfo.solcVersion,
      { ...buildInfo.input, sources: { ...buildInfo.input.sources, ...added } },
      group.map(({ source }) => source.contract)
    )
    for (const { name, source } of group) {
      const { abi, bytecode } = compiled.get(source.contract)!
      derived.set(name, { abi, bytecode, source: { ...source, commit: repositories[repository].commit } })
    }
  }

  const locals = entries.flatMap(([name, source]) => source.kind === "local" ? [{ name, source }] : [])
  if (locals.length > 0) {
    const files = [...new Set(locals.map(({ source }) => source.file))]
    const version: CompilerVersion = "0.8.27"
    const compiled = yield* compile(
      version,
      {
        language: "Solidity",
        sources: Object.fromEntries(
          yield* Effect.forEach(files, (file) => Effect.map(readLocal(file), (content) => [file, { content }]))
        ),
        settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun" }
      },
      locals.map(({ source }) => `${source.file}:${source.contract}`)
    )
    for (const { name, source } of locals) {
      const { abi, bytecode } = compiled.get(`${source.file}:${source.contract}`)!
      derived.set(name, { abi, bytecode, source })
    }
  }

  const client = Option.map(
    options.mainnetRpcUrl,
    (url) => createPublicClient({ transport: http(url, { retryCount: 3 }) })
  )
  for (const [name, source] of entries) {
    if (source.kind !== "runtime") continue

    const abi = source.abi === undefined ? [] : derived.get(source.abi)?.abi
    if (abi === undefined) return yield* failed(name, `no artifact ${source.abi}`)

    const code = Option.isSome(client)
      ? yield* Effect.tryPromise({
        try: () => client.value.getCode({ address: source.address }),
        // viem's full message names the RPC URL, which is a secret.
        catch: (cause) => failed(name, cause instanceof BaseError ? cause.shortMessage : "eth_getCode failed")
      })
      : yield* fs.readFileString(path.join(options.artifacts, `${name}.json`)).pipe(
        Effect.flatMap(decode(Committed, name)),
        Effect.map((committed) => committed.bytecode),
        Effect.mapError(() => failed(name, "not committed; set ENSFORGE_MAINNET_RPC_URL to read its code from mainnet"))
      )
    if (code === undefined || code === "0x") return yield* failed(name, `no code at ${source.address}`)

    derived.set(name, { abi, bytecode: code, source })
  }

  for (const [name, source] of entries) {
    if (source.kind !== "sourcify") continue

    const contract = yield* upstream.sourcify(source.chainId, source.address, "abi,creationBytecode").pipe(
      Effect.flatMap((json) => Schema.decodeUnknownEffect(SourcifyContract)(json)),
      Effect.mapError((cause) => failed(name, String(cause)))
    )
    if (contract.match !== "exact_match") {
      return yield* failed(name, `${source.address} on ${source.chainId} is a ${contract.match ?? "missing"} match`)
    }
    derived.set(name, { abi: contract.abi as Abi, bytecode: contract.creationBytecode.recompiledBytecode, source })
  }

  return new Map([...derived].sort(([a], [b]) => a.localeCompare(b)))
})
