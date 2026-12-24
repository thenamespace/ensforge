import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Records, Resolver, Role, Write } from "@ensforge/sdk/effect"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { texts } from "@ensforge/testing/internal/fixtures/values"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress, http, namehash, sliceHex, zeroAddress } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import permissionedResolverImpl from "@ensforge/testing/artifacts/v2/PermissionedResolverImpl.json" with {
  type: "json"
}
import { encodedString, resolve, textCall } from "@ensforge/testing/test/chain/chain.test-utils"

// An ensforge client on the devnet's L1 that signs as `account`.
const ensforgeOn = Effect.fnUntraced(function*(account: PrivateKeyAccount) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const layer = Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    account,
    storage: Plan.memoryStorage()
  })

  return { l1, layer }
})

DevnetTest.layer(Mainnet, { isolate: true })("Resolver writes on the Mainnet devnet", (it) => {
  it.effect("removes a name's resolver, then points it at the default resolver", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn(Accounts.alice)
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
        const { l1, layer } = yield* ensforgeOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const account = Accounts.bob.address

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
        const { l1, layer } = yield* ensforgeOn(Accounts.bob)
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
      const { l1, layer } = yield* ensforgeOn(Accounts.bob)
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
        const { l1, layer } = yield* ensforgeOn(Accounts.alice)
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
            args: [Role.all, Accounts.alice.address]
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
      const { layer } = yield* ensforgeOn(Accounts.alice)

      const first = yield* Write.send(Resolver.deploy({ salt: 1n })).pipe(Effect.provide(layer))
      const error = yield* Effect.flip(Write.prepare(Resolver.deploy({ salt: 1n }))).pipe(Effect.provide(layer))

      assert.strictEqual(error._tag, "InputError")
      assert.deepInclude(error.reason, { _tag: "SaltTaken", address: first.value.resolver })
    }))

  it.effect("upgrades a resolver to an implementation that accepts it, and refuses one that does not", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn(Accounts.bob)
      const { name, facts } = yield* l1.fixtures.byId("records.v2")
      const implementation = yield* l1.deploy({
        label: "test.permissionedResolverImplementation",
        artifact: { abi: Abis.v2.permissionedResolver, bytecode: permissionedResolverImpl.bytecode as `0x${string}` },
        args: [Accounts.owner.address]
      })

      const refused = yield* Effect.flip(
        Write.prepare(Resolver.upgrade({ name, implementation: Accounts.carol.address }))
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
  it.effect.each(
    [
      ["an ENSv1 name", "records.v1", Accounts.alice],
      ["an ENSv2 name", "records.v2", Accounts.bob]
    ] as const
  )(
    "copies the records of %s to a new PermissionedResolver before switching to it",
    ([, id, holder]) =>
      Effect.gen(function*() {
        const { l1, layer } = yield* ensforgeOn(holder)
        const { name } = yield* l1.fixtures.byId(id)

        const { info, plan, profile } = yield* Effect.gen(function*() {
          const { value } = yield* Write.send(Resolver.deploy())
          const write = Resolver.set({
            name,
            resolver: value.resolver,
            records: "copy",
            allowIncompleteRecords: true
          })
          const plan = yield* Write.prepare(write)
          yield* Write.send(write)
          const info = yield* Resolver.get({ name, strict: true })
          const profile = yield* Records.get({ name, texts: ["url", "description"], addresses: ["eth"] })

          return { info, plan, profile }
        }).pipe(Effect.provide(layer))

        assert.strictEqual(info.kind, "permissioned-resolver")
        assert.strictEqual(plan.calls[0]?.to, info.address)
        assert.include(plan.warnings.map((warning) => warning.code), "RECORDS_MAY_BE_INCOMPLETE")
        assert.deepStrictEqual(profile.texts, { url: texts.url, description: texts.description })
        assert.strictEqual(profile.addresses.eth, holder.address)
      }),
    { meta: { cases: ["R36", "M:B5"] } }
  )

  it.effect(
    "copies a migrated ENSv1 name's records from its ENSv1 PublicResolver to PublicResolverV2",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* ensforgeOn(Accounts.alice)
        const { name, facts } = yield* l1.fixtures.byId("migration.wrapped-unlocked")
        const publicResolverV2 = l1.ensV2.publicResolver.address

        yield* Write.send(
          Resolver.set({ name, resolver: publicResolverV2, records: "copy", allowIncompleteRecords: true })
        ).pipe(Effect.provide(layer))
        const url = yield* l1.use((client) =>
          client.readContract({
            address: publicResolverV2,
            abi: Abis.shared.textResolver,
            functionName: "text",
            args: [namehash(name), "url"]
          })
        )

        assert.strictEqual(url, facts["url"])
      }),
    { meta: { cases: ["R36", "M:B3"] } }
  )

  it.effect(
    "previews a copy, and refuses it before signing when no indexer lists the record keys",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* ensforgeOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")

        const { copy, refused } = yield* Effect.gen(function*() {
          const copy = yield* Resolver.getRecordCopy({ name })
          const { value } = yield* Write.send(Resolver.deploy())
          const refused = yield* Effect.flip(
            Write.prepare(Resolver.set({ name, resolver: value.resolver, records: "copy" }))
          )

          return { copy, refused }
        }).pipe(Effect.provide(layer))

        assert.isFalse(copy.complete)
        assert.strictEqual(copy.resolver, l1.ensV1.publicResolver.address)
        assert.strictEqual(copy.records.texts?.["url"], texts.url)
        assert.strictEqual(
          copy.records.contentHash,
          "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
        )
        assert.strictEqual(refused.reason._tag, "RecordsUnknown")
      }),
    { meta: { cases: ["R37"] } }
  )

  it.effect("copies the default EVM address alone, so chains without an address keep following it", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("records.v1")
      const [alice, bob] = [Accounts.alice.address, Accounts.bob.address]
      const defaultCoin = "2147483648"

      const { copy, moved } = yield* Effect.gen(function*() {
        // Base's own address equals the default; Polygon is kept off it.
        yield* Write.send(Records.set({
          name,
          clear: true,
          addresses: { [defaultCoin]: alice, base: alice, "2147483785": zeroAddress }
        }))
        const copy = yield* Resolver.getRecordCopy({ name })
        const { value } = yield* Write.send(Resolver.deploy())
        yield* Write.send(
          Resolver.set({ name, resolver: value.resolver, records: "copy", allowIncompleteRecords: true })
        )
        yield* Write.send(Records.set({ name, addresses: { [defaultCoin]: bob } }))
        const moved = yield* Records.get({ name, addresses: ["eth", "op", "base", 0x8000_0089n] })

        return { copy, moved }
      }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(copy.records.addresses, {
        [defaultCoin]: alice,
        "2147492101": alice,
        "2147483785": zeroAddress
      })
      assert.deepStrictEqual(moved.addresses, { eth: bob, op: bob, base: alice, "2147483785": null })
    }))

  it.effect("leaves behind a content hash that reads as a URI no write takes, and copies the rest", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("records.v1")
      // An IPNS record that inlines a DNSLink domain, as old records do.
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV1.publicResolver.address,
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setContenthash",
          args: [namehash(name), "0xe5010172000f6170702e756e69737761702e6f7267"]
        })
      })

      const { copy, plan } = yield* Effect.gen(function*() {
        const { value } = yield* Write.send(Resolver.deploy())

        return {
          copy: yield* Resolver.getRecordCopy({ name }),
          plan: yield* Write.prepare(
            Resolver.set({ name, resolver: value.resolver, records: "copy", allowIncompleteRecords: true })
          )
        }
      }).pipe(Effect.provide(layer))

      assert.include(copy.notCopied, "contenthash")
      assert.strictEqual(copy.records.texts?.["url"], texts.url)
      assert.include(plan.warnings.map((warning) => warning.code), "RECORDS_NOT_COPIED")
    }))

  it.effect("refuses to copy an ENSv2 name's records to PublicResolverV2, which cannot hold them", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* ensforgeOn(Accounts.bob)
      const { name } = yield* l1.fixtures.byId("records.v2")

      const error = yield* Effect.flip(
        Write.prepare(
          Resolver.set({
            name,
            resolver: l1.ensV2.publicResolver.address,
            records: "copy",
            allowIncompleteRecords: true
          })
        )
      ).pipe(Effect.provide(layer))

      assert.strictEqual(error.reason._tag, "ResolverProfileUnsupported")
    }))
})
