import type { ContractRef, DevnetError, SetupModule } from "devnet/effect"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { fileURLToPath } from "node:url"
import { type Abi, type Address, type ContractConstructorArgs, type Hex, isAddress, isHex } from "viem"

/**
 * A committed artifact could not be read, or is not what its caller needs.
 *
 * @internal
 */
export class ArtifactError extends Data.TaggedError("ArtifactError")<{
  readonly name: string
  readonly message: string
}> {}

/**
 * A committed artifact: creation code (runtime code for code copied from mainnet) and the ABI it is typed with.
 *
 * @internal
 */
export interface Artifact<abi extends Abi = Abi> {
  readonly abi: abi
  readonly bytecode: Hex
  /** Where mainnet runs the code, for runtime artifacts. */
  readonly address: Address | undefined
}

const File = Schema.fromJsonString(Schema.Struct({
  abi: Schema.Array(Schema.Unknown),
  bytecode: Schema.String.pipe(Schema.refine((value): value is Hex => isHex(value))),
  source: Schema.Struct({
    kind: Schema.String,
    address: Schema.optionalKey(Schema.String.pipe(Schema.refine((value): value is Address => isAddress(value))))
  })
}))

/**
 * Reads `artifacts/<name>.json` through the setup context, so the file is part of the module's cache key. With
 * `abi`, the artifact is typed with that ABI, usually the one `@ensforge/contracts` publishes for the contract;
 * otherwise with the artifact's own.
 *
 * @internal
 */
export const load: {
  <const abi extends Abi>(ctx: SetupModule.Context<unknown>, name: string, abi: abi): Effect.Effect<
    Artifact<abi>,
    ArtifactError
  >
  (ctx: SetupModule.Context<unknown>, name: string): Effect.Effect<Artifact, ArtifactError>
} = Effect.fnUntraced(function*(ctx: SetupModule.Context<unknown>, name: string, abi?: Abi) {
  const bytes = yield* ctx.readFile(fileURLToPath(new URL(`./artifacts/${name}.json`, import.meta.url))).pipe(
    Effect.mapError((cause) => new ArtifactError({ name, message: cause.message }))
  )
  const file = yield* Schema.decodeUnknownEffect(File)(new TextDecoder().decode(bytes)).pipe(
    Effect.mapError((cause) => new ArtifactError({ name, message: cause.message }))
  )

  if (abi === undefined) {
    return { abi: file.abi as Abi, bytecode: file.bytecode, address: file.source.address }
  }

  // Deploys encode their arguments with the artifact's constructor: a published ABI may leave it out, or be a fork's
  // (Basenames' registry takes an owner, ENS's does not).
  const constructor = (file.abi as Abi).filter((entry) => entry.type === "constructor")
  const typed = [...abi.filter((entry) => entry.type !== "constructor"), ...constructor] as Abi

  return { abi: typed, bytecode: file.bytecode, address: file.source.address }
})

/**
 * Places a runtime artifact's code at the address mainnet runs it at, labelled `label`.
 *
 * @internal
 */
export const place = Effect.fnUntraced(function*<const abi extends Abi, const label extends string>(
  ctx: SetupModule.Context<unknown>,
  params: { readonly label: label; readonly name: string; readonly abi: abi }
) {
  const artifact = yield* load(ctx, params.name, params.abi)
  if (artifact.address === undefined) {
    return yield* new ArtifactError({ name: params.name, message: "is not runtime code copied from mainnet" })
  }

  const placed: ContractRef.ContractRef<abi, label> = yield* ctx.etch({
    label: params.label,
    abi: artifact.abi,
    address: artifact.address,
    code: artifact.bytecode
  })

  return placed
})

/**
 * Deploys a committed artifact, typed with `abi` when given. ENS deployed its contracts from an EOA, and most of
 * their constructors make `msg.sender` the owner, so `salt: "none"` deploys by CREATE from the module's deployer.
 *
 * @internal
 */
export const deploy = <const label extends string, const abi extends Abi = Abi>(
  ctx: SetupModule.Context<unknown>,
  params: {
    readonly label: label
    readonly name: string
    readonly abi?: abi | undefined
    readonly args?: ContractConstructorArgs<abi> | undefined
    readonly salt?: Hex | "none" | undefined
  }
): Effect.Effect<ContractRef.ContractRef<abi, label>, ArtifactError | DevnetError.DevnetError> =>
  Effect.flatMap(
    params.abi === undefined
      ? load(ctx, params.name) as Effect.Effect<Artifact<abi>, ArtifactError>
      : load(ctx, params.name, params.abi),
    (artifact) => ctx.deploy({ label: params.label, artifact, args: params.args, salt: params.salt })
  )
