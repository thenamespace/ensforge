import { DevnetError, type SetupModule } from "devnet/effect"
import type { DevnetClient } from "devnet/viem"
import * as Effect from "effect/Effect"
import {
  type Abi,
  type Address,
  type ContractConstructorArgs,
  type ContractFunctionArgs,
  type ContractFunctionName,
  type ContractFunctionReturnType,
  encodeFunctionData,
  type EncodeFunctionDataParameters,
  isAddress,
  isAddressEqual,
  type ReadContractParameters
} from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { accounts } from "../accounts.ts"
import * as Artifact from "../Artifact.ts"
import type { ensV1 } from "../modules/ensV1/index.ts"
import type { ensV2 } from "../modules/ensV2/index.ts"
import type { mocks } from "../modules/mocks.ts"
import { FixtureError, type Profile } from "./Fixture.ts"

type Outputs = SetupModule.Outputs<[typeof ensV1.ref, typeof ensV2.ref, typeof mocks.ref]>

/**
 * The ENSv1 contracts, as the `ensV1` module left them.
 *
 * @internal
 */
export type V1 = Outputs["ensV1"]

/**
 * The ENSv2 contracts, as the `ensV2` module left them.
 *
 * @internal
 */
export type V2 = Outputs["ensV2"]

/**
 * A contract a fixture calls: a module's contract, or `{ address, abi }` for one the fixture found.
 *
 * @internal
 */
export interface Target<abi extends Abi> {
  readonly address: Address
  readonly abi: abi
}

/**
 * What a fixture's phases can fail with.
 *
 * @internal
 */
export type Error = FixtureError | DevnetError.DevnetError | Artifact.ArtifactError

/**
 * What a fixture's phases work with: the devnet's ENS contracts, transactions from the named accounts, reads, cheats
 * and the chain's clock.
 *
 * @internal
 */
export interface Context {
  readonly profile: Profile
  readonly v1: V1
  readonly mocks: Outputs["mocks"]
  /** The ENSv2 contracts; fails on a devnet without them. */
  readonly v2: Effect.Effect<V2, FixtureError>
  readonly clock: SetupModule.Context<unknown>["clock"]
  /** Sends `functionName(args)` to `contract` from `account`: the owner by default, or an impersonated address. */
  readonly call: <const abi extends Abi, const fn extends ContractFunctionName<abi, "nonpayable" | "payable">>(
    contract: Target<abi>,
    functionName: fn,
    args: ContractFunctionArgs<abi, "nonpayable" | "payable", fn>,
    options?: { readonly account?: PrivateKeyAccount | Address | undefined; readonly value?: bigint | undefined }
  ) => Effect.Effect<void, DevnetError.DevnetError>
  readonly read: <
    const abi extends Abi,
    const fn extends ContractFunctionName<abi, "pure" | "view">,
    const args extends ContractFunctionArgs<abi, "pure" | "view", fn>
  >(
    contract: Target<abi>,
    functionName: fn,
    args: args
  ) => Effect.Effect<ContractFunctionReturnType<abi, "pure" | "view", fn, args>, DevnetError.DevnetError>
  /** Runs `f` with the chain's anvil client: impersonation, balances, code. */
  readonly cheat: <A>(f: (client: DevnetClient) => Promise<A>) => Effect.Effect<A, DevnetError.DevnetError>
  /** Deploys a committed artifact for this fixture by CREATE2, under a label of its own. */
  readonly deploy: <const abi extends Abi>(params: {
    readonly name: string
    readonly abi: abi
    readonly args?: ContractConstructorArgs<abi> | undefined
  }) => Effect.Effect<Target<abi>, DevnetError.DevnetError | Artifact.ArtifactError>
  /** Fails the build when `actual` is not `expected`; addresses match in any case. */
  readonly expect: (label: string, actual: unknown, expected: unknown) => Effect.Effect<void, FixtureError>
}

const viemFailed = (method: string, description: string) => (cause: unknown) =>
  new DevnetError.DevnetError({
    module: "fixtures",
    method,
    reason: new DevnetError.ViemFailed({ errorName: "ReadFailed", description, cause })
  })

/**
 * The context of fixture `id`'s phases, on the chain a setup module runs on.
 *
 * @internal
 */
export const make = (
  ctx: SetupModule.Context<unknown>,
  params: {
    readonly id: string
    readonly profile: Profile
    readonly v1: V1
    readonly mocks: Outputs["mocks"]
    readonly v2: V2 | undefined
  }
): Context => {
  let deploys = 0

  return {
    profile: params.profile,
    v1: params.v1,
    mocks: params.mocks,
    v2: params.v2 === undefined
      ? Effect.fail(new FixtureError({ fixture: params.id, message: `needs ENSv2, which ${params.profile} lacks` }))
      : Effect.succeed(params.v2),
    clock: ctx.clock,
    call: (contract, functionName, args, options) =>
      Effect.asVoid(ctx.send({
        account: options?.account ?? accounts.owner,
        to: contract.address,
        value: options?.value,
        data: encodeFunctionData({ abi: contract.abi, functionName, args } as EncodeFunctionDataParameters)
      })),
    read: (contract, functionName, args) =>
      Effect.tryPromise({
        try: () =>
          ctx.client.readContract(
            { address: contract.address, abi: contract.abi, functionName, args } as ReadContractParameters
          ),
        catch: viemFailed("read", `${params.id}: ${functionName}`)
      }) as never,
    cheat: (f) => Effect.tryPromise({ try: () => f(ctx.client), catch: viemFailed("cheat", params.id) }),
    deploy: ({ name, abi, args }) => {
      deploys += 1

      return Artifact.deploy(ctx, { label: `fixture.${params.id}.${deploys}`, name, abi, args })
    },
    expect: (label, actual, expected) => {
      const same = typeof actual === "string" && typeof expected === "string" && isAddress(actual, { strict: false })
          && isAddress(expected, { strict: false })
        ? isAddressEqual(actual, expected)
        : actual === expected

      return same
        ? Effect.void
        : Effect.fail(
          new FixtureError({ fixture: params.id, message: `${label}: ${String(actual)}, expected ${String(expected)}` })
        )
    }
  }
}
