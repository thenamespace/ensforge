import { assert } from "@effect/vitest"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Records, Write } from "@ensforge/sdk/effect"
import * as Wagmi from "@ensforge/sdk/Wagmi"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"
import { createConfig, mock } from "wagmi"
import { connect, disconnect, switchAccount } from "wagmi/actions"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"

// wagmi's actions are Promise APIs with no Effect form, so the tests call them with `Effect.promise`.

// A wagmi app on the devnet's L1 with two wallets: wagmi's own mock connector, which sends through the node as alice
// or bob (anvil signs for its dev accounts), and an ensforge client over it.
const wagmiApp = Effect.fnUntraced(function*() {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const config = createConfig({
    chains: [l1.chain],
    connectors: [mock({ accounts: [accounts.alice.address] }), mock({ accounts: [accounts.bob.address] })],
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    storage: null
  })
  const ens = Wagmi.fromConfig(config, {
    deployment: toDeployment(l1),
    publicRpc: false,
    storage: Plan.memoryStorage()
  })
  const [alice, bob] = config.connectors

  return { l1, config, ens, alice: alice!, bob: bob! }
})

DevnetTest.layer(Mainnet)("Wagmi.fromConfig on the Mainnet devnet", (it) => {
  it.effect("reads through the wagmi config's transport", () =>
    Effect.gen(function*() {
      const { ens, l1 } = yield* wagmiApp()
      const { name } = yield* l1.fixtures.byId("records.v2")

      const url = yield* Records.getText({ name, key: "url" }).pipe(Effect.provideService(Ensforge.Ensforge, ens))

      assert.strictEqual(ens.chain.id, l1.chainId)
      assert.strictEqual(url, "https://ensforge.com")
    }))

  it.effect("reads as no wallet while no connector is connected, or after it disconnects", () =>
    Effect.gen(function*() {
      const { alice, config, ens, l1 } = yield* wagmiApp()
      const { name } = yield* l1.fixtures.byId("records.v1")
      const send = Write.send(Records.set({ name, texts: { url: "https://alice.xyz" } })).pipe(
        Effect.provideService(Ensforge.Ensforge, ens),
        Effect.flip
      )

      const before = yield* send
      const keyBefore = Ensforge.cacheKey(ens)
      yield* Effect.promise(() => connect(config, { connector: alice }))
      const keyConnected = Ensforge.cacheKey(ens)
      yield* Effect.promise(() => disconnect(config, { connector: alice }))
      const after = yield* send

      assert.strictEqual(before._tag, "WalletError")
      assert.strictEqual(before.reason._tag, "WalletNotConfigured")
      assert.strictEqual(after.reason._tag, "WalletNotConfigured")
      assert.strictEqual(keyBefore, `${l1.chainId}::`)
      assert.strictEqual(keyConnected, `${l1.chainId}:${accounts.alice.address.toLowerCase()}:`)
      assert.strictEqual(Ensforge.cacheKey(ens), keyBefore)
    }))

  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("plans and signs each send as the account connected when it runs, and keys caches by it", () =>
      Effect.gen(function*() {
        const { alice, bob, config, ens, l1 } = yield* wagmiApp()
        const own = { alice: yield* l1.fixtures.byId("records.v1"), bob: yield* l1.fixtures.byId("records.v2") }
        const setUrl = (name: string) =>
          Write.send(Records.set({ name, texts: { url: "https://switched.example" } })).pipe(
            Effect.provideService(Ensforge.Ensforge, ens)
          )
        yield* Effect.promise(() => connect(config, { connector: alice }))
        yield* Effect.promise(() => connect(config, { connector: bob }))

        yield* Effect.promise(() => switchAccount(config, { connector: alice }))
        const asAlice = { key: Ensforge.cacheKey(ens), sent: yield* setUrl(own.alice.name) }
        yield* Effect.promise(() => switchAccount(config, { connector: bob }))
        const asBob = { key: Ensforge.cacheKey(ens), sent: yield* setUrl(own.bob.name) }

        assert.strictEqual(asAlice.key, `${l1.chainId}:${accounts.alice.address.toLowerCase()}:`)
        assert.strictEqual(asBob.key, `${l1.chainId}:${accounts.bob.address.toLowerCase()}:`)
        assert.strictEqual(asAlice.sent.plan.account, accounts.alice.address)
        assert.strictEqual(asAlice.sent.receipts.at(-1)?.from, accounts.alice.address.toLowerCase())
        assert.strictEqual(asBob.sent.plan.account, accounts.bob.address)
        assert.strictEqual(asBob.sent.receipts.at(-1)?.from, accounts.bob.address.toLowerCase())
      }))
  })
})
