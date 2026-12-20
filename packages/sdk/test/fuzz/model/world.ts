import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import type * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import { http } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { funds } from "../../chain/registration/registration.test-utils.ts"
import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"

/**
 * The accounts commands act as.
 *
 * @internal
 */
export const actorNames = ["alice", "bob", "carol"] as const

/**
 * @internal
 */
export type ActorName = (typeof actorNames)[number]

/**
 * ENSv2 `.eth` labels the fuzzer registers; none is seeded.
 *
 * @internal
 */
export const v2Labels = ["fuzzalpha", "fuzzbeta", "fuzzgamma"] as const

/**
 * Seeded ENSv1 names the fuzzer changes: alice's unwrapped `.eth` name with a PublicResolver and records, and her
 * wrapped one without fuses. Both are reserved on ENSv2, so they can migrate.
 *
 * @internal
 */
export const v1Fixtures = ["records.v1", "v1.wrapped"] as const

/**
 * The label of every subname commands create.
 *
 * @internal
 */
export const subLabel = "sub"

const l1Chain = Devnet.chain(Mainnet, "l1")

/**
 * The Mainnet devnet's Ethereum chain.
 *
 * @internal
 */
export type L1 = (typeof l1Chain)["Service"]

/**
 * Chain constants the model needs, read once.
 *
 * @internal
 */
export interface Constants {
  readonly gracePeriod: bigint
  readonly v1GracePeriod: bigint
}

/**
 * Everything a sequence runs against: the chain, the actors and their clients, the names and the chain's constants.
 *
 * @internal
 */
export interface World {
  readonly l1: L1
  readonly actors: Readonly<Record<ActorName, PrivateKeyAccount>>
  /** An ensforge client per actor, signing as that actor. */
  readonly as: Readonly<Record<ActorName, Context.Context<Ensforge.Ensforge>>>
  /** An ensforge client without an account, for reads. */
  readonly reader: Context.Context<Ensforge.Ensforge>
  readonly v1Names: ReadonlyArray<string>
  readonly constants: Constants
}

/**
 * Builds the world: funds the actors with both payment tokens, and builds a client per actor in the scope. Each
 * client keeps its plans in memory and reads every block afresh, so a read after a write sees it.
 *
 * @internal
 */
export const makeWorld = Effect.gen(function*() {
  const l1 = yield* l1Chain
  const actors = { alice: accounts.alice, bob: accounts.bob, carol: accounts.carol }
  const { dai, usdc } = l1.ensV2.paymentTokens
  yield* Effect.forEach(
    Object.values(actors),
    (actor) => l1.fund({ address: actor.address, tokens: { [usdc]: funds, [dai]: funds } }),
    { discard: true }
  )
  const client = (account?: PrivateKeyAccount) =>
    Layer.build(Ensforge.layer({
      chain: l1.chain,
      transports: { [l1.chainId]: http(l1.rpcUrl) },
      deployment: toDeployment(l1),
      ...(account === undefined ? {} : { account }),
      storage: Plan.memoryStorage(),
      pollingInterval: 50,
      cacheTime: 0,
      publicRpc: false
    }))

  const [gracePeriod, v1GracePeriod] = yield* l1.use((client) =>
    Promise.all([
      client.readContract({
        address: l1.ensV2.ethRegistrar.address,
        abi: Abis.v2.ethRegistrar,
        functionName: "GRACE_PERIOD"
      }),
      client.readContract({
        address: l1.ensV1.baseRegistrar.address,
        abi: Abis.v1.baseRegistrar,
        functionName: "GRACE_PERIOD"
      })
    ])
  )
  const v1Names = yield* Effect.forEach(v1Fixtures, (id) => Effect.map(l1.fixtures.byId(id), (entry) => entry.name))

  return {
    l1,
    actors,
    as: {
      alice: yield* client(actors.alice),
      bob: yield* client(actors.bob),
      carol: yield* client(actors.carol)
    },
    reader: yield* client(),
    v1Names,
    constants: { gracePeriod, v1GracePeriod }
  } satisfies World
})
