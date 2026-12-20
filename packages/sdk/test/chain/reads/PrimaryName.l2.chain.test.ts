import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { PrimaryName } from "@ensforge/sdk/effect"
import { Devnet, Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, namehash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { L2 } from "../../devnet/index.ts"
import { l2Client } from "./reads.test-utils.ts"

// L2 primary names are read on the L2 when the client reaches it: its L2ReverseRegistrar, then the default name, then
// the forward check. A client without the chain reads Ethereum's proof of it, through a gateway.
DevnetTest.layer(L2)("PrimaryName reads of L2 primary names", (it) => {
  // `records.v1`, which alice owns, with its address for `coinType` set to `address`.
  const setAddress = Effect.fnUntraced(function*(coinType: bigint, address: Address) {
    const l1 = yield* Devnet.chain(L2, "l1")
    const fixture = yield* l1.fixtures.byId("records.v1")

    yield* l1.send({
      account: accounts.alice,
      to: factAddress(fixture.facts, "resolver"),
      data: encodeFunctionData({
        abi: Abis.v1.publicResolver,
        functionName: "setAddr",
        args: [namehash(fixture.name), coinType, address.toLowerCase() as Address]
      })
    })

    return fixture.name
  })

  it.effect(
    "reads each L2's primary name on the L2, and through Ethereum without the chain",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(L2, "l1")
        const reaching = yield* l2Client()
        const ethereumOnly = yield* l2Client({ l1Only: true })
        const alice = accounts.alice.address
        const chains = [reaching.l2.base, reaching.l2.optimism, reaching.l2.linea]

        const read = yield* Effect.gen(function*() {
          const names = yield* Effect.forEach(chains, (chain) =>
            Effect.gen(function*() {
              const name = yield* setAddress(0x8000_0000n | BigInt(chain.chainId), accounts.alice.address)
              yield* chain.send({
                account: accounts.alice,
                to: chain.l2Namespaces.reverseRegistrar!.address,
                data: encodeFunctionData({ abi: Abis.v1.l2ReverseRegistrar, functionName: "setName", args: [name] })
              })

              const coin = { chainId: chain.chainId }

              return yield* Effect.all([
                PrimaryName.get({ address: alice, coin, strict: true }).pipe(Effect.provide(reaching.layer)),
                PrimaryName.get({ address: alice, coin, strict: true }).pipe(Effect.provide(ethereumOnly.layer))
              ])
            }))

          // Ethereum's path fails from here on; the L2 path does not use it. A pinned block is Ethereum's, so it is read
          // there whatever the client reaches.
          yield* l1.gateways.override("l2PrimaryNames", "fail")
          const base = { address: alice, coin: { chainId: reaching.l2.base.chainId } }
          const blockNumber = yield* l1.use((client) => client.getBlockNumber())
          const failing = yield* Effect.all([
            PrimaryName.get(base).pipe(Effect.provide(reaching.layer)),
            Effect.flip(PrimaryName.get(base)).pipe(Effect.provide(ethereumOnly.layer)),
            Effect.flip(PrimaryName.get({ ...base, blockNumber })).pipe(Effect.provide(reaching.layer))
          ])

          return { names, failing }
        }).pipe(Snapshot.isolated(L2))

        const name = (yield* l1.fixtures.byId("records.v1")).name
        assert.deepStrictEqual(read.names, chains.map(() => [name, name]))
        const [onL2, unreachable, pinned] = read.failing
        assert.strictEqual(onL2, name)
        assert.deepStrictEqual([unreachable._tag, unreachable.reason._tag], ["GatewayError", "GatewayRequestFailed"])
        assert.include(unreachable.message, `a transport for chain ${reaching.l2.base.chainId}`)
        assert.deepStrictEqual([pinned._tag, pinned.reason._tag], ["GatewayError", "GatewayRequestFailed"])
      }),
    { meta: { cases: ["P41"] } }
  )

  it.effect(
    "falls back to the default name on the L2, and verifies that the name resolves back",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(L2, "l1")
        const { layer } = yield* l2Client()
        const alice = accounts.alice.address
        // OP Mainnet: `records.v1` has no address of its own there, so its default EVM address applies.
        const read = PrimaryName.get({ address: alice, coin: { chainId: 10 } })

        const [fallback, mismatch, unverified, error] = yield* Effect.gen(function*() {
          const name = yield* setAddress(0x8000_0000n, accounts.alice.address)
          yield* l1.send({
            account: accounts.alice,
            to: l1.ensV1.defaultReverseRegistrar.address,
            data: encodeFunctionData({ abi: Abis.v1.defaultReverseRegistrar, functionName: "setName", args: [name] })
          })
          const fallback = yield* read

          // An OP Mainnet address of someone else's: the name no longer resolves back.
          yield* setAddress(0x8000_000an, accounts.bob.address)

          return yield* Effect.all([
            read,
            PrimaryName.get({ address: alice, coin: { chainId: 10 }, verify: false }),
            Effect.flip(PrimaryName.get({ address: alice, coin: { chainId: 10 }, strict: true }))
          ]).pipe(Effect.map((rest) => [fallback, ...rest] as const))
        }).pipe(Snapshot.isolated(L2), Effect.provide(layer))

        const name = (yield* l1.fixtures.byId("records.v1")).name
        assert.deepStrictEqual([fallback, mismatch, unverified], [name, null, name])
        assert.deepStrictEqual([error._tag, error.reason._tag], ["ResolverError", "PrimaryNameMismatch"])
      }),
    { meta: { cases: ["P42", "P09"] } }
  )
})
