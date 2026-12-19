import { createRequire } from "node:module"

import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { Abi, Hex } from "viem"

import { SetupError } from "../errors.ts"

/** The solc-js builds the devnet compiles with, matching the ENS builds byte for byte. */
const compilers = { "0.8.25": "solc-0.8.25", "0.8.27": "solc-0.8.27" } as const

/** A solc version the devnet compiles with. */
export type CompilerVersion = keyof typeof compilers

/** A Solidity standard-JSON input. */
export interface StandardJsonInput {
  readonly language: "Solidity"
  readonly sources: { readonly [sourceName: string]: { readonly content: string } }
  readonly settings: { readonly [key: string]: unknown }
}

/** A compiled contract. */
export interface Compiled {
  readonly abi: Abi
  readonly bytecode: Hex
}

const Output = Schema.fromJsonString(Schema.Struct({
  errors: Schema.optionalKey(Schema.Array(Schema.Struct({ severity: Schema.String, formattedMessage: Schema.String }))),
  contracts: Schema.optionalKey(
    Schema.Record(
      Schema.String,
      Schema.Record(
        Schema.String,
        Schema.Struct({
          abi: Schema.Array(Schema.Unknown),
          evm: Schema.Struct({ bytecode: Schema.Struct({ object: Schema.String }) })
        })
      )
    )
  )
}))

/**
 * The sources `roots` import, transitively, resolving each import as solc does: relative paths against the importing
 * file, others through the longest remapping whose context contains the importing file. A contract's metadata hash
 * covers only these sources, so compiling them alone gives the original bytecode and keeps solc-js within its memory.
 */
export const importClosure = (input: StandardJsonInput, roots: ReadonlyArray<string>): StandardJsonInput => {
  const configured = input.settings["remappings"]
  const remappings = (Array.isArray(configured) ? configured : [])
    .filter((remapping): remapping is string => typeof remapping === "string")
    .map((remapping) => {
      const [left = "", target = ""] = remapping.split("=")
      const [context, prefix] = left.includes(":") ? left.split(":") as [string, string] : ["", left]

      return { context, prefix, target }
    })
    .sort((a, b) => b.context.length - a.context.length || b.prefix.length - a.prefix.length)

  const included = new Map<string, { readonly content: string }>()
  const pending = [...roots]
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    const source = input.sources[file]
    if (included.has(file) || source === undefined) continue

    included.set(file, source)
    for (const [, imported = ""] of source.content.matchAll(/^\s*import\s[^"']*["']([^"']+)["']/gm)) {
      if (imported.startsWith("./") || imported.startsWith("../")) {
        const parts = file.split("/").slice(0, -1)
        for (const segment of imported.split("/")) {
          if (segment === "..") parts.pop()
          else if (segment !== ".") parts.push(segment)
        }
        pending.push(parts.join("/"))
        continue
      }

      const remapping = remappings.find(({ context, prefix }) =>
        file.startsWith(context) && imported.startsWith(prefix)
      )
      pending.push(remapping === undefined ? imported : remapping.target + imported.slice(remapping.prefix.length))
    }
  }

  return { ...input, sources: Object.fromEntries(included) }
}

const require = createRequire(import.meta.url)

/**
 * Compiles `contracts` (`sourceName:ContractName`) from a standard-JSON input. Only their bytecode and ABI are
 * selected; the metadata hash does not depend on the output selection, so the bytecode matches the original build.
 */
export const compile = Effect.fnUntraced(function*(
  version: CompilerVersion,
  input: StandardJsonInput,
  contracts: ReadonlyArray<string>
) {
  const failed = (message: string) =>
    SetupError.make({ message: `solc ${version} (${contracts.join(", ")}): ${message}` })

  // solc-js is an untyped CommonJS module.
  const solc = require(compilers[version]) as {
    readonly compile: (input: string) => string
    readonly version: () => string
  }
  if (!solc.version().startsWith(`${version}+`)) return yield* failed(`loaded ${solc.version()}`)

  const outputSelection: { [file: string]: { [contract: string]: ReadonlyArray<string> } } = {}
  for (const contract of contracts) {
    const [file = "", name = ""] = contract.split(":")
    outputSelection[file] = { ...outputSelection[file], [name]: ["abi", "evm.bytecode.object"] }
  }
  const pruned = importClosure(input, Object.keys(outputSelection))

  const output = yield* Schema.decodeUnknownEffect(Output)(
    solc.compile(JSON.stringify({ ...pruned, settings: { ...pruned.settings, outputSelection } }))
  ).pipe(Effect.mapError((cause) => failed(String(cause))))

  const errors = (output.errors ?? []).filter((error) => error.severity === "error")
  if (errors.length > 0) return yield* failed(errors.map((error) => error.formattedMessage).join("\n"))

  const compiled = new Map<string, Compiled>()
  for (const contract of contracts) {
    const [file = "", name = ""] = contract.split(":")
    const result = output.contracts?.[file]?.[name]
    if (result === undefined) return yield* failed(`${contract} is not in the output`)

    compiled.set(contract, { abi: result.abi as Abi, bytecode: `0x${result.evm.bytecode.object}` })
  }

  return compiled
})
