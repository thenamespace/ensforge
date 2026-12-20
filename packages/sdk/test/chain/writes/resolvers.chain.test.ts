import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Resolver, Role, Write } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { getAddress, http, namehash, sliceHex, zeroAddress } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { accounts } from "../../devnet/accounts.ts"
import permissionedResolverImpl from "../../devnet/artifacts/v2/PermissionedResolverImpl.json" with { type: "json" }
import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"
import { encodedString, resolve, textCall } from "../chain.test-utils.ts"

// An ensforge client on the devnet's L1 that signs as `account`.
const ensforgeOn = Effect.fnUntraced(function*(account: PrivateKeyAccount) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: toDeployment(l1),
    account,
    storage: Plan.memoryStorage()
  })

  return { l1, layer }
})

DevnetTest.layer(Mainnet)("Resolver writes on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("removes a name's resolver, then points it at the default resolver", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* ensforgeOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const registry = { address: l1.ensV1.registry.address, abi: Abis.v1.ensRegistry } as const
        const resolverOf = l1.use((client) =>
          client.readContract({ ...registry, functionName: "resolver", args: [namehash(name)] })
        )

        yield* Write.send(Resolver.set({ name, resolver: null })).pipe(Effect.provide(layer))
        const removed = yield* resolverOf
        yield* Write.send(Resolver.set({ name, resolver: "default" })).pipe(Effect.provide(layer))
        const restored = yield* resolverOf

        assert.strictEqual(removed, zeroAddress)
        assert.strictEqual(restored, l1.ensV1.publicResolver.address)
      }))

    it.effect(
      "refuses an address without code unless allowNonContract is set",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* ensforgeOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("records.v1")
          const account = accounts.bob.address

          const refused = yield* Effect.flip(Write.prepare(Resolver.set({ name, resolver: account })))
            .pipe(Effect.provide(layer))
          yield* Write.send(Resolver.set({ name, resolver: account, allowNonContract: true }))
            .pipe(Effect.provide(layer))
          const resolver = yield* l1.use((client) =>
            client.readContract({
              address: l1.ensV1.registry.address,
              abi: Abis.v1.ensRegistry,
              functionName: "resolver",
              args: [namehash(name)]
            })
          )

          assert.strictEqual(refused.reason._tag, "ResolverNotDeployed")
          assert.strictEqual(resolver, account)
        }),
      { meta: { cases: ["M:B14"] } }
    )

    it.effect(
      "unlinks a name from a shared record set and links it back",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* ensforgeOn(accounts.bob)
          const linked = yield* l1.fixtures.byId("records.v2.linked")
          const name = linked.name
          const target = String(linked.facts["target"])
          const shared = yield* Resolver.getLink({ name: target, strict: true }).pipe(Effect.provide(layer))

          yield* Write.send(Resolver.link({ name, to: null })).pipe(Effect.provide(layer))
          const own = yield* Resolver.getLink({ name, strict: true }).pipe(Effect.provide(layer))
          const unlinkedUrl = yield* resolve(l1, name, textCall(name, "url"))
          yield* Write.send(Resolver.link({ name, to: target })).pipe(Effect.provide(layer))
          const relinked = yield* Resolver.getLink({ name, strict: true }).pipe(Effect.provide(layer))
          const relinkedUrl = yield* resolve(l1, name, textCall(name, "url"))

          assert.notStrictEqual(own.recordId, shared.recordId)
          assert.strictEqual(unlinkedUrl, encodedString(""))
          assert.strictEqual(relinked.recordId, shared.recordId)
          assert.strictEqual(relinkedUrl, yield* resolve(l1, target, textCall(target, "url")))
        }),
      { meta: { cases: ["R22", "M:B7"] } }
    )

    it.effect("refuses to link to a name without records on the resolver", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* ensforgeOn(accounts.bob)
        const { name } = yield* l1.fixtures.byId("records.v2.linked")

        const error = yield* Effect.flip(Write.prepare(Resolver.link({ name, to: "nobody.eth" })))
          .pipe(Effect.provide(layer))

        assert.strictEqual(error._tag, "InputError")
        assert.strictEqual(error.reason._tag, "InvalidArgument")
      }))

    it.effect(
      "deploys a resolver with records for a name, giving the signer every role",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* ensforgeOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v2.registered")

          const sent = yield* Write.send(Resolver.deploy({ name, records: { texts: { url: "https://alice.dev" } } }))
            .pipe(Effect.provide(layer))
          const info = yield* Resolver.get({ name, strict: true }).pipe(Effect.provide(layer))
          const url = yield* resolve(l1, name, textCall(name, "url"))
          const everyRole = yield* l1.use((client) =>
            client.readContract({
              address: sent.value.resolver,
              abi: Abis.v2.permissionedResolver,
              functionName: "hasRootRoles",
              args: [Role.all, accounts.alice.address]
            })
          )

          assert.strictEqual(info.address, sent.value.resolver)
          assert.strictEqual(info.kind, "permissioned-resolver")
          assert.strictEqual(url, encodedString("https://alice.dev"))
          assert.isTrue(everyRole)
        }),
      { meta: { cases: ["M:B5"] } }
    )

    it.effect("refuses a salt the account already deployed a resolver with", () =>
      Effect.gen(function*() {
        const { layer } = yield* ensforgeOn(accounts.alice)

        const first = yield* Write.send(Resolver.deploy({ salt: 1n })).pipe(Effect.provide(layer))
        const error = yield* Effect.flip(Write.prepare(Resolver.deploy({ salt: 1n }))).pipe(Effect.provide(layer))

        assert.strictEqual(error._tag, "InputError")
        assert.deepInclude(error.reason, { _tag: "SaltTaken", address: first.value.resolver })
      }))

    it.effect("upgrades a resolver to an implementation that accepts it, and refuses one that does not", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* ensforgeOn(accounts.bob)
        const { name, facts } = yield* l1.fixtures.byId("records.v2")
        const implementation = yield* l1.deploy({
          label: "test.permissionedResolverImplementation",
          artifact: { abi: Abis.v2.permissionedResolver, bytecode: permissionedResolverImpl.bytecode as `0x${string}` },
          args: [accounts.owner.address]
        })

        const refused = yield* Effect.flip(
          Write.prepare(Resolver.upgrade({ name, implementation: accounts.carol.address }))
        ).pipe(Effect.provide(layer))
        yield* Write.send(Resolver.upgrade({ name, implementation: implementation.address })).pipe(
          Effect.provide(layer)
        )
        const slot = yield* l1.use((client) =>
          client.getStorageAt({
            address: getAddress(String(facts["resolver"])),
            slot: "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"
          })
        )

        assert.strictEqual(refused.reason._tag, "UpgradeNotApproved")
        assert.strictEqual(getAddress(sliceHex(slot ?? "0x", 12)), getAddress(implementation.address))
      }))
  })
})
