import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan } from "@ensforge/sdk"
import { Ensforge, Hca, PrimaryName, Write } from "@ensforge/sdk/effect"
import { innerCalls } from "@ensforge/sdk/internal/hca/calls"
import { Accounts, DevnetClient } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { bytesToHex, encodeFunctionData, http, labelhash, namehash } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"
import { packetToBytes } from "viem/ens"

// The client of a test on the devnet's L1, signing as `account`.
const signingAs = Effect.fnUntraced(function*(account: PrivateKeyAccount) {
  const l1 = yield* Devnet.chain(Mainnet, "l1")

  return Ensforge.layer({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: DevnetClient.deployment(l1),
    publicRpc: false,
    account,
    storage: Plan.memoryStorage()
  })
})

DevnetTest.layer(Mainnet, { isolate: true })("PrimaryName.set on the Mainnet devnet", (it) => {
  it.effect(
    "clears the Ethereum primary name so the default name applies again",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { facts } = yield* l1.fixtures.byId("primary.default-reverse")
        const other = String((yield* l1.fixtures.byId("primary.mismatch")).facts["name"])
        const bob = Accounts.bob.address

        const [set, cleared] = yield* Effect.gen(function*() {
          yield* Write.send(PrimaryName.set({ name: other, verify: false }))
          const set = yield* PrimaryName.get({ address: bob, verify: false })
          yield* Write.send(PrimaryName.set({ name: null }))

          return [set, yield* PrimaryName.get({ address: bob })]
        }).pipe(Effect.provide(yield* signingAs(Accounts.bob)))

        assert.deepStrictEqual([set, cleared], [other, facts["defaultName"]])
      }),
    { meta: { cases: ["P02"] } }
  )

  it.effect("sets the default name over a different Ethereum name, and clears both with `all`", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      // Alice's own name: its ETH address is hers, its default EVM address bob's.
      const { name } = yield* l1.fixtures.byId("records.v1")
      const alice = Accounts.alice.address
      const read = Effect.all([
        PrimaryName.get({ address: alice }),
        PrimaryName.get({ address: alice, coin: "default", verify: false })
      ])

      const { plan, set, cleared } = yield* Effect.gen(function*() {
        const plan = yield* Write.prepare(PrimaryName.set({ name, coin: "default" }))
        yield* Write.send(plan)
        const set = yield* read
        yield* Write.send(PrimaryName.set({ name: null, coin: "all" }))

        return { plan, set, cleared: yield* read }
      }).pipe(Effect.provide(yield* signingAs(Accounts.alice)))

      assert.deepStrictEqual(plan.warnings.map((warning) => warning.code), ["DEFAULT_PRIMARY_NAME_ETHEREUM_ONLY"])
      assert.deepStrictEqual(plan.touches, { names: [], addresses: [alice] })
      // Alice's Ethereum name was another, so it was cleared and the default name applies on Ethereum.
      assert.deepStrictEqual(set, [name, name])
      assert.deepStrictEqual(cleared, [null, null])
    }))

  it.effect(
    "refuses names that are not normalized or have encoded labels, and names that do not resolve back",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const other = String((yield* l1.fixtures.byId("primary.addr-reverse")).facts["name"])
        const carol = Accounts.carol.address

        const { refused, read } = yield* Effect.gen(function*() {
          const refused = yield* Effect.forEach(
            ["Rev-Carol.eth", `[${labelhash("rev-carol").slice(2)}].eth`, other],
            (name) => Effect.flip(Write.prepare(PrimaryName.set({ name })))
          )
          yield* Write.send(PrimaryName.set({ name: other, verify: false }))

          return {
            refused,
            read: yield* Effect.all([
              PrimaryName.get({ address: carol }),
              PrimaryName.get({ address: carol, verify: false })
            ])
          }
        }).pipe(Effect.provide(yield* signingAs(Accounts.carol)))

        assert.deepStrictEqual(refused.map((error) => [error._tag, error.reason._tag]), [
          ["InputError", "InvalidName"],
          ["InputError", "InvalidName"],
          ["ResolverError", "PrimaryNameMismatch"]
        ])
        assert.deepStrictEqual(read, [null, other])
      }),
    { meta: { cases: ["P07", "P08"] } }
  )

  it.effect("writes the name's missing address first with `ensureForward`", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const { name, facts } = yield* l1.fixtures.byId("records.v1")
      // Alice's name, pointed at bob.
      yield* l1.send({
        account: Accounts.alice,
        to: factAddress(facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setAddr",
          args: [namehash(name), Accounts.bob.address]
        })
      })

      const { refused, plan, read } = yield* Effect.gen(function*() {
        const refused = yield* Effect.flip(Write.prepare(PrimaryName.set({ name })))
        const plan = yield* Write.prepare(PrimaryName.set({ name, ensureForward: true }))
        yield* Write.send(plan)

        return { refused, plan, read: yield* PrimaryName.get({ address: Accounts.alice.address }) }
      }).pipe(Effect.provide(yield* signingAs(Accounts.alice)))

      assert.deepStrictEqual([refused._tag, refused.reason._tag], ["ResolverError", "PrimaryNameMismatch"])
      assert.deepStrictEqual(plan.steps.map((step) => step.id), ["forward", "write"])
      assert.deepStrictEqual(plan.touches?.names, [name])
      assert.strictEqual(read, name)
    }))

  it.effect("writes the missing address with `ensureForward` when `verify` is off", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const { name, facts } = yield* l1.fixtures.byId("records.v1")
      // Alice's name, pointed at bob.
      yield* l1.send({
        account: Accounts.alice,
        to: factAddress(facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v1.publicResolver,
          functionName: "setAddr",
          args: [namehash(name), Accounts.bob.address]
        })
      })

      const read = yield* Effect.gen(function*() {
        yield* Write.send(PrimaryName.set({ name, ensureForward: true, verify: false }))

        return yield* PrimaryName.get({ address: Accounts.alice.address })
      }).pipe(Effect.provide(yield* signingAs(Accounts.alice)))

      assert.strictEqual(read, name)
    }))

  it.effect("writes the missing address of an ENSv2 name through its PermissionedResolver's name-keyed setter", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const { name, facts } = yield* l1.fixtures.byId("records.v2")
      // Bob's name, pointed at alice.
      yield* l1.send({
        account: Accounts.bob,
        to: factAddress(facts, "resolver"),
        data: encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "setAddress",
          args: [bytesToHex(packetToBytes(name)), 60n, Accounts.alice.address]
        })
      })

      const read = yield* Effect.gen(function*() {
        yield* Write.send(PrimaryName.set({ name, ensureForward: true }))

        return yield* PrimaryName.get({ address: Accounts.bob.address })
      }).pipe(Effect.provide(yield* signingAs(Accounts.bob)))

      assert.strictEqual(read, name)
    }))

  it.effect("names a contract the signer owns, and refuses an address it may not name before sending", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const contract = factAddress((yield* l1.fixtures.byId("primary.contract")).facts, "address")
      const alice = Accounts.alice.address

      const cleared = yield* Effect.gen(function*() {
        yield* Write.send(PrimaryName.set({ name: null, address: contract }))

        return yield* PrimaryName.get({ address: contract })
      }).pipe(Effect.provide(yield* signingAs(Accounts.user)))
      const refused = yield* Effect.flip(Write.prepare(PrimaryName.set({ name: "rev-alice.eth", address: alice })))
        .pipe(Effect.provide(yield* signingAs(Accounts.bob)))

      assert.isNull(cleared)
      assert.deepStrictEqual([refused._tag, refused.reason._tag], ["AuthorizationError", "NotApproved"])
    }))

  it.effect(
    "names a contract as its ContractNamer through the ENSv2 adapter, and refuses a non-namer before sending",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name, facts } = yield* l1.fixtures.byId("primary.contract-namer")
        const contract = factAddress(facts, "address")
        const deployment = DevnetClient.deployment(l1)

        const { plan, read } = yield* Effect.gen(function*() {
          const plan = yield* Write.prepare(PrimaryName.set({ name, address: contract }))
          yield* Write.send(plan)

          return { plan, read: yield* PrimaryName.get({ address: contract }) }
        }).pipe(Effect.provide(yield* signingAs(Accounts.user2)))
        const refused = yield* Effect.flip(Write.prepare(PrimaryName.set({ name, address: contract }))).pipe(
          Effect.provide(yield* signingAs(Accounts.bob))
        )

        // The claim makes the namer the reverse node's owner, which the resolver's `setName` then requires.
        assert.deepStrictEqual(plan.steps.map((step) => [step.id, step.calls.map((call) => call.to)]), [[
          "write",
          [deployment.v2?.contracts.reverseRegistrarAdapter, deployment.v1?.contracts.publicResolver]
        ]])
        assert.strictEqual(read, name)
        assert.deepStrictEqual([refused._tag, refused.reason._tag], ["AuthorizationError", "NotApproved"])
      }),
    { meta: { cases: ["P31"] } }
  )

  it.effect("leaves the signer's own reverse record to the signer when a route sends as another account", () =>
    Effect.gen(function*() {
      const via = Write.via({ id: "relayer", sender: () => Effect.succeed(Accounts.bob.address) })

      const plan = yield* Write.prepare(PrimaryName.set({ name: "rev-alice.eth" }), { via }).pipe(
        Effect.provide(yield* signingAs(Accounts.alice))
      )

      assert.deepStrictEqual(plan.steps.map((step) => [step.id, step.from]), [["write", "signer"]])
      assert.deepStrictEqual(plan.warnings.map((warning) => warning.code), ["PRIMARY_NAME_ROUTED_TO_SIGNER"])
    }))

  it.effect("sets the signer's default name through its HCA, with the adapter's HCA entry point", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const { name } = yield* l1.fixtures.byId("records.v1")
      const adapter = DevnetClient.deployment(l1).v2?.contracts.defaultReverseRegistrarAdapter

      const { hca, sent, primary } = yield* Effect.gen(function*() {
        const hca = yield* Hca.predictAddress()
        const sent = yield* Write.send(PrimaryName.set({ name, coin: "default" }), { via: Hca.route() })
        const primary = yield* PrimaryName.get({ address: Accounts.alice.address, coin: "default", verify: false })

        return { hca, sent, primary }
      }).pipe(Effect.provide(yield* signingAs(Accounts.alice)))
      const ran = sent.plan.calls.flatMap((call) =>
        call.to === hca ? Result.getOrElse(innerCalls(call), () => []).map((inner) => inner.to) : []
      )

      assert.notInclude(sent.plan.warnings.map(({ code }) => code), "PRIMARY_NAME_ROUTED_TO_SIGNER")
      assert.include(ran, adapter)
      assert.strictEqual(primary, name)
    }))

  // P24: the adapters name only the owner the HCA factory certifies for the calling HCA.
  it.effect(
    "refuses an HCA naming an account other than its owner",
    () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("records.v1")
        const adapter = DevnetClient.deployment(l1).v2?.contracts.defaultReverseRegistrarAdapter ??
          Accounts.owner.address
        const setForBob = {
          to: adapter,
          data: encodeFunctionData({
            abi: Abis.v2.defaultReverseRegistrarAdapter,
            functionName: "setNameWithHCA",
            args: [Accounts.bob.address, name]
          }),
          value: 0n
        }

        const error = yield* Effect.flip(Write.send(Hca.execute({ calls: [setForBob] }))).pipe(
          Effect.provide(yield* signingAs(Accounts.alice))
        )

        assert.strictEqual(`${error._tag}.${error.reason._tag}`, "AuthorizationError.NotApproved")
        assert.include(error.message, "the HCA belongs to another account")
      }),
    { meta: { cases: ["P24"] } }
  )
})
