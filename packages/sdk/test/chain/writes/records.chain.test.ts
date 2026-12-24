import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { PrimaryName, Records, Resolver, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { addresses } from "@ensforge/testing/internal/fixtures/values"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { encodeAbiParameters, encodeFunctionData, namehash, parseAbi, toFunctionSelector, zeroAddress } from "viem"

import { resolve } from "@ensforge/testing/test/chain/chain.test-utils"
import { signerOn } from "./writes.test-utils.ts"

const agentKey = "agent-registration[0x0000000000000000000000000000000000000001][1]"
const ipfs = "ipfs://bafybeibj6lixxzqtsb45ysdjnupvqkufgdvzqbnvmhw2kf7cfkesy7r7d4"
// ENSIP-11 coin types of Base and Polygon.
const base = "2147492101"
const polygon = "2147483785"

DevnetTest.layer(Mainnet, { isolate: true })("Records.set on the Mainnet devnet", (it) => {
  it.effect.each(
    [
      ["an ENSv1 PublicResolver", "records.v1", Accounts.alice],
      ["a PermissionedResolver", "records.v2", Accounts.bob]
    ] as const
  )(
    "writes every encoding to %s, then deletes with null",
    ([, id, holder]) =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(holder)
        const { name } = yield* l1.fixtures.byId(id)
        const read = Records.get({
          name,
          texts: ["url", "unicode", agentKey],
          addresses: ["eth", "btc", BigInt(base), BigInt(polygon)],
          contentHash: true,
          interfaces: ["0x01ffc9a7"]
        })

        const { written, legacyAddr, deleted } = yield* Effect.gen(function*() {
          yield* Write.send(Records.set({
            name,
            texts: { url: "https://lifecycle.example", unicode: "Ünïcødé 👋", [agentKey]: "agent-2" },
            addresses: {
              eth: Accounts.carol.address,
              btc: addresses.btcTaproot.text,
              [base]: Accounts.user.address,
              // The zero address is a value, not a deletion: it blocks the default EVM address.
              [polygon]: zeroAddress
            },
            contentHash: ipfs,
            interfaces: { "0x01ffc9a7": Accounts.carol.address }
          }))
          const written = yield* read
          const legacyAddr = yield* resolve(
            l1,
            name,
            encodeFunctionData({ abi: Abis.shared.addrResolver, functionName: "addr", args: [namehash(name)] })
          )
          yield* Write.send(Records.set({ name, texts: { url: null }, addresses: { btc: null } }))
          const deleted = yield* read

          return { written, legacyAddr, deleted }
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(written.texts, {
          url: "https://lifecycle.example",
          unicode: "Ünïcødé 👋",
          [agentKey]: "agent-2"
        })
        assert.deepStrictEqual(written.addresses, {
          eth: Accounts.carol.address,
          btc: addresses.btcTaproot.text,
          [base]: Accounts.user.address,
          [polygon]: null
        })
        assert.strictEqual(written.contentHash?.uri, ipfs)
        assert.deepStrictEqual(written.interfaces, { "0x01ffc9a7": Accounts.carol.address })
        // `setAddr(node, 60, …)` is what `addr(node)` answers.
        assert.strictEqual(legacyAddr, encodeAbiParameters([{ type: "address" }], [Accounts.carol.address]))
        assert.strictEqual(deleted.texts.url, null)
        assert.strictEqual(deleted.addresses.btc, null)
        assert.strictEqual(deleted.texts.unicode, "Ünïcødé 👋")
      }),
    { meta: { cases: ["K01", "K03", "K04", "K09", "K15", "K21", "K41"] } }
  )

  it.effect(
    "falls back to the default EVM address for a deleted ETH address, not for the zero address",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.bob)
        const { name } = yield* l1.fixtures.byId("records.v2")

        const { fallback, blocked } = yield* Effect.gen(function*() {
          yield* Write.send(Records.set({ name, addresses: { eth: null } }))
          const fallback = yield* Records.getAddress({ name })
          yield* Write.send(Records.set({ name, addresses: { eth: zeroAddress } }))
          const blocked = yield* Records.getAddress({ name })

          return { fallback, blocked }
        }).pipe(Effect.provide(layer))

        assert.strictEqual(fallback, Accounts.carol.address)
        assert.isNull(blocked)
      }),
    { meta: { cases: ["K02"] } }
  )

  it.effect(
    "writes compressed, CBOR and URI ABI records, and deletes every content type at once",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.bob)
        const { name } = yield* l1.fixtures.byId("records.v2")
        const abi = parseAbi(["function ping() returns (bool)"])
        const abiOf = (contentTypes: bigint) =>
          Effect.map(Records.get({ name, abi: { contentTypes } }), (records) => records.abi)

        const result = yield* Effect.gen(function*() {
          yield* Write.send(Records.set({ name, abi: { value: null } }))
          const cleared = yield* abiOf(15n)
          yield* Write.send([
            Records.set({ name, abi: { contentType: 2n, value: abi } }),
            Records.set({ name, abi: { contentType: 4n, value: abi } }),
            Records.set({ name, abi: { contentType: 8n, value: "ipfs://abi.example" } })
          ])
          const zlib = yield* abiOf(2n)
          const cbor = yield* abiOf(4n)
          const uri = yield* abiOf(8n)
          yield* Write.send(Records.set({ name, abi: { value: null } }))
          const deleted = yield* abiOf(15n)

          return { cleared, zlib, cbor, uri, deleted }
        }).pipe(Effect.provide(layer))

        assert.isNull(result.cleared)
        assert.deepInclude(result.zlib, { contentType: 2n, abi })
        assert.deepInclude(result.cbor, { contentType: 4n, abi })
        assert.strictEqual(result.uri?.uri, "ipfs://abi.example")
        assert.isNull(result.deleted)
      })
  )

  it.effect(
    "writes data records to a PermissionedResolver",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.bob)
        const { name } = yield* l1.fixtures.byId("records.v2")

        const records = yield* Write.send(Records.set({ name, data: { "eth.ens.example": "0x1234" } })).pipe(
          Effect.andThen(Records.get({ name, data: ["eth.ens.example", "never-set"] })),
          Effect.provide(layer)
        )

        assert.deepStrictEqual(records.data, { "eth.ens.example": "0x1234", "never-set": null })
      }),
    { meta: { cases: ["K31", "M:B5"] } }
  )

  it.effect(
    "clears every record of a name by bumping its record version",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")

        const { before, after, records } = yield* Effect.gen(function*() {
          const before = yield* Resolver.get({ name, strict: true })
          yield* Write.send(Records.set({ name, clear: true }))
          const after = yield* Resolver.get({ name, strict: true })
          const records = yield* Records.get({
            name,
            texts: ["url", "description"],
            addresses: ["eth", "btc"],
            contentHash: true,
            abi: true,
            interfaces: ["0x01ffc9a7"]
          })

          return { before, after, records }
        }).pipe(Effect.provide(layer))

        assert.strictEqual(after.version, (before.version ?? 0n) + 1n)
        assert.deepInclude(records, {
          texts: { url: null, description: null },
          addresses: { eth: null, btc: null },
          contentHash: null,
          abi: null,
          interfaces: { "0x01ffc9a7": null }
        })
      }),
    { meta: { cases: ["M:B1", "R28"] } }
  )

  it.effect(
    "clears a linked name onto a record set of its own, leaving the shared one",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.bob)
        const linked = yield* l1.fixtures.byId("records.v2.linked")
        const target = String(linked.facts["target"])

        const { own, shared } = yield* Effect.gen(function*() {
          yield* Write.send(Records.set({ name: linked.name, clear: true }))
          const own = yield* Records.getText({ name: linked.name, key: "url" })
          const shared = yield* Records.getText({ name: target, key: "url" })

          return { own, shared }
        }).pipe(Effect.provide(layer))

        assert.isNull(own)
        assert.strictEqual(shared, "https://ensforge.com")
      }),
    { meta: { cases: ["R22", "M:B7"] } }
  )

  it.effect(
    "warns when a write hides the PermissionedResolver's default record, which a clear does not reveal",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.carol)
        const { name } = yield* l1.fixtures.byId("records.v2.default")
        const url = Records.getText({ name, key: "url" })

        const { own, cleared, first, forward, second } = yield* Effect.gen(function*() {
          const write = Records.set({ name, texts: { url: "https://own.example" } })
          // Only the write that takes the name off the default record warns.
          const first = yield* Write.prepare(write)
          const forward = yield* Write.prepare(PrimaryName.set({ name, ensureForward: true }))
          yield* Write.send(write)
          const second = yield* Write.prepare(write)
          const own = yield* url
          yield* Write.send(Records.set({ name, clear: true }))
          const cleared = yield* url

          return { own, cleared, first, forward, second }
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(first.warnings.map((warning) => warning.code), ["RECORDS_NOT_COPIED"])
        assert.deepStrictEqual(forward.warnings.map((warning) => warning.code), ["RECORDS_NOT_COPIED"])
        assert.deepStrictEqual(second.warnings, [])
        assert.strictEqual(own, "https://own.example")
        assert.isNull(cleared)
      }),
    { meta: { cases: ["K40"] } }
  )

  it.effect(
    "writes records to PublicResolverV2 before pointing a migrated wrapped name at it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("migration.wrapped-unlocked")
        const publicResolverV2 = l1.ensV2.publicResolver.address
        const write = Records.set({ name, resolver: publicResolverV2, texts: { url: "https://moved.example" } })

        const { plan, resolver, url } = yield* Effect.gen(function*() {
          const plan = yield* Write.prepare(write)
          yield* Write.send(write)
          const resolver = yield* Resolver.get({ name, strict: true })
          const url = yield* Records.getText({ name, key: "url" })

          return { plan, resolver, url }
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(plan.calls.map((call) => call.to), [publicResolverV2, l1.ensV2.ethRegistry.address])
        assert.isTrue(plan.calls[1]?.data.startsWith(toFunctionSelector("setResolver(uint256,address)")))
        assert.strictEqual(resolver.address, publicResolverV2)
        assert.strictEqual(url, "https://moved.example")
      }),
    { meta: { cases: ["M:B3"] } }
  )

  it.effect("refuses before signing when the signer does not own the name", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.bob)
      const { name } = yield* l1.fixtures.byId("records.v1")

      const error = yield* Effect.flip(Write.prepare(Records.set({ name, texts: { url: "https://bob.example" } })))
        .pipe(Effect.provide(layer))

      assert.deepInclude(error.reason, { _tag: "NotOwner", owner: Accounts.alice.address })
    }))

  it.effect(
    "refuses a write to another's PermissionedResolver it switches to, naming that resolver",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")
        const records = yield* l1.fixtures.byId("records.v2")
        const resolver = factAddress(records.facts, "resolver")

        const error = yield* Effect.flip(
          Write.prepare(Records.set({ name, resolver, texts: { url: "https://x.example" } }))
        ).pipe(Effect.provide(layer))

        assert.strictEqual(error.reason._tag, "MissingRoles")
        assert.strictEqual(error.contract, resolver)
      }),
    { meta: { cases: ["R22"] } }
  )

  it.effect("refuses to switch the resolver of a wrapped name whose fuse forbids it", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("v1.wrapped.locked.cannot-set-resolver")

      const error = yield* Effect.flip(
        Write.prepare(
          Records.set({ name, resolver: l1.ensV2.publicResolver.address, texts: { url: "https://x.example" } })
        )
      ).pipe(Effect.provide(layer))

      assert.strictEqual(error.reason._tag, "FuseBurned")
    }))

  it.effect.each(
    [
      ["an ENSv1 PublicResolver", "records.v1", Accounts.alice],
      ["a PermissionedResolver", "records.v2", Accounts.bob]
    ] as const
  )(
    "writes an app's typed records to %s and reads them back decoded",
    ([, id, holder]) =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(holder)
        const { name } = yield* l1.fixtures.byId(id)
        const Profile = Records.schema({
          texts: { "com.example.settings": Schema.fromJsonString(Schema.Struct({ theme: Schema.String })) },
          addresses: { [base]: true }
        })
        const read = Records.getTyped({ name, schema: Profile })

        const { written, invalid, deleted } = yield* Effect.gen(function*() {
          yield* Write.send(Records.setTyped({
            name,
            schema: Profile,
            records: {
              texts: { "com.example.settings": { theme: "dark" } },
              addresses: { [base]: Accounts.user.address }
            }
          }))
          const written = yield* read
          yield* Write.send(Records.set({ name, texts: { "com.example.settings": "not json" } }))
          const invalid = yield* Effect.flip(read)
          yield* Write.send(
            Records.setTyped({ name, schema: Profile, records: { texts: { "com.example.settings": null } } })
          )
          const deleted = yield* read

          return { written, invalid, deleted }
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(written.texts, { "com.example.settings": { theme: "dark" } })
        assert.deepStrictEqual(written.addresses, { [base]: Accounts.user.address })
        assert.deepStrictEqual([invalid._tag, invalid.reason._tag], ["ResolverError", "RecordInvalid"])
        assert.isNull(deleted.texts["com.example.settings"])
      }),
    { meta: { cases: ["K46"] } }
  )
})
