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
import { FixtureError } from "./Fixture.ts"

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
 * What every fixture phase can do on the chain it runs on: transactions from the named accounts, reads, cheats,
 * deploys, checks and the chain's clock.
 *
 * @internal
 */
export interface Verbs {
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
  /**
   * Deploys a committed artifact for this fixture, under a label of its own: by CREATE2, or with `salt: "none"` by
   * CREATE from `deployer`, for constructors that make `msg.sender` the owner.
   */
  readonly deploy: <const abi extends Abi>(params: {
    readonly name: string
    readonly abi: abi
    readonly args?: ContractConstructorArgs<abi> | undefined
    readonly salt?: "none" | undefined
  }) => Effect.Effect<Target<abi>, DevnetError.DevnetError | Artifact.ArtifactError>
  /** The setup module's own key, which `deploy` with `salt: "none"` deploys from. */
  readonly deployer: PrivateKeyAccount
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
 * The verbs of fixture `id`'s phases, on the chain a setup module runs on.
 *
 * @internal
 */
export const make = (ctx: SetupModule.Context<unknown>, params: { readonly id: string }): Verbs => {
  let deploys = 0

  return {
    clock: ctx.clock,
    deployer: ctx.accounts.deployer,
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
    deploy: ({ name, abi, args, salt }) => {
      deploys += 1

      return Artifact.deploy(ctx, { label: `fixture.${params.id}.${deploys}`, name, abi, args, salt })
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
