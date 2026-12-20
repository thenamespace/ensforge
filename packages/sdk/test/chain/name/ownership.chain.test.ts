import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Name, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { hexToBigInt, namehash, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

DevnetTest.layer(Mainnet)("ENSv1 ownership writes on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "transfers a .eth name as its registrant and manager, moving both",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped")

          const plan = yield* Write.prepare(Name.transfer({ name, to: accounts.bob.address, setEthAddress: true }))
            .pipe(Effect.provide(layer))
          yield* Write.send(plan).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
          // ENSv2 resolution no longer reaches this unreserved name, so its resolver is read directly.
          const eth = yield* l1.use((client) =>
            client.readContract({
              address: l1.ensV1.publicResolver.address,
              abi: Abis.v1.publicResolver,
              functionName: "addr",
              args: [namehash(name)]
            })
          )

          assert.deepStrictEqual(plan.warnings, [])
          assert.strictEqual(state.registrant, accounts.bob.address)
          assert.strictEqual(state.manager, accounts.bob.address)
          assert.strictEqual(eth, accounts.bob.address)
        }),
      { meta: { cases: ["M:A2"] } }
    )

    it.effect(
      "moves only the registrar token with role registrant, and the registrant reclaims the manager",
      () =>
        Effect.gen(function*() {
          const { l1, layer: alice } = yield* signerOn(accounts.alice)
          const { layer: bob } = yield* signerOn(accounts.bob)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")

          // Bob manages alice's name: he hands the registry record on, she reclaims it.
          yield* Write.send(Name.setManager({ name, manager: accounts.carol.address })).pipe(Effect.provide(bob))
          const handedOn = yield* Name.get({ name }).pipe(Effect.provide(alice))
          yield* Write.send(Name.reclaim({ name })).pipe(Effect.provide(alice))
          const reclaimed = yield* Name.get({ name }).pipe(Effect.provide(alice))
          yield* Write.send(Name.transfer({ name, to: accounts.bob.address, role: "registrant" }))
            .pipe(Effect.provide(alice))
          const moved = yield* Name.get({ name }).pipe(Effect.provide(alice))

          assert.deepInclude(handedOn, { manager: accounts.carol.address, registrant: accounts.alice.address })
          assert.deepInclude(reclaimed, { manager: accounts.alice.address, registrant: accounts.alice.address })
          assert.deepInclude(moved, { manager: accounts.alice.address, registrant: accounts.bob.address })
        }),
      { meta: { cases: ["M:A3"] } }
    )

    it.effect(
      "transfers a registrar token received without the registry record, and one never in the registry",
      () =>
        Effect.gen(function*() {
          const { l1, layer: alice } = yield* signerOn(accounts.alice)
          const { layer: bob } = yield* signerOn(accounts.bob)
          const handedOff = yield* l1.fixtures.byId("v1.unwrapped.transferred")
          const orphan = yield* l1.fixtures.byId("v1.unwrapped.registrar-only")

          yield* Write.send(Name.transfer({ name: handedOff.name, to: accounts.carol.address })).pipe(
            Effect.provide(bob)
          )
          const plan = yield* Write.prepare(
            Name.transfer({ name: orphan.name, to: accounts.carol.address, setEthAddress: true })
          ).pipe(Effect.provide(alice))
          yield* Write.send(plan).pipe(Effect.provide(alice))
          const states = yield* Effect.forEach(
            [handedOff.name, orphan.name],
            (name) => Name.get({ name }).pipe(Effect.provide(alice))
          )

          assert.deepStrictEqual(plan.warnings.map((warning) => warning.code), ["ETH_ADDRESS_NOT_SET"])
          for (const state of states) {
            assert.deepInclude(state, { manager: accounts.carol.address, registrant: accounts.carol.address })
          }
        }),
      { meta: { cases: ["O03", "O04"] } }
    )

    it.effect(
      "transfers a wrapped name, clearing its token approval",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v1.wrapped.approved")

          yield* Write.send(Name.transfer({ name, to: accounts.bob.address })).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name }).pipe(Effect.provide(layer))
          const approved = yield* l1.use((client) =>
            client.readContract({
              address: l1.ensV1.nameWrapper.address,
              abi: Abis.v1.nameWrapper,
              functionName: "getApproved",
              args: [hexToBigInt(namehash(name))]
            })
          )

          assert.strictEqual(state.owner, accounts.bob.address)
          assert.strictEqual(approved, zeroAddress)
        }),
      { meta: { cases: ["W13"] } }
    )

    it.effect("refuses a transfer the NameWrapper's fuses forbid, and a registrant role on a wrapped name", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const locked = yield* l1.fixtures.byId("v1.wrapped.locked.cannot-transfer")
        const plain = yield* l1.fixtures.byId("v1.wrapped")

        const burned = yield* Effect.flip(Write.prepare(Name.transfer({ name: locked.name, to: accounts.bob.address })))
          .pipe(Effect.provide(layer))
        const role = yield* Effect.flip(
          Write.prepare(Name.transfer({ name: plain.name, to: accounts.bob.address, role: "registrant" }))
        ).pipe(Effect.provide(layer))

        assert.strictEqual(burned.reason._tag, "FuseBurned")
        assert.strictEqual(role.reason._tag, "UnsupportedProtocol")
      }))

    it.effect("sets the TTL of unwrapped and wrapped names, and refuses one cannotSetTtl guards", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const unwrapped = yield* l1.fixtures.byId("v1.unwrapped")
        const wrapped = yield* l1.fixtures.byId("v1.wrapped")
        const locked = yield* l1.fixtures.byId("v1.wrapped.locked.cannot-set-ttl")

        yield* Effect.forEach(
          [unwrapped.name, wrapped.name],
          (name) => Write.send(Name.setTtl({ name, ttl: 3600n })).pipe(Effect.provide(layer))
        )
        const ttls = yield* Effect.forEach(
          [unwrapped.name, wrapped.name],
          (name) => Effect.map(Name.get({ name }).pipe(Effect.provide(layer)), (state) => state.ttl)
        )
        const burned = yield* Effect.flip(Write.prepare(Name.setTtl({ name: locked.name, ttl: 3600n })))
          .pipe(Effect.provide(layer))
        const negative = yield* Effect.flip(Write.prepare(Name.setTtl({ name: unwrapped.name, ttl: -1n })))
          .pipe(Effect.provide(layer))

        assert.deepStrictEqual(ttls, [3600n, 3600n])
        assert.strictEqual(burned.reason._tag, "FuseBurned")
        assert.deepInclude(negative.reason, { _tag: "InvalidArgument", argument: "ttl" })
      }))

    it.effect(
      "refuses a manager change or reclaim from an account that is neither registrant nor manager",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.carol)
          const { name } = yield* l1.fixtures.byId("v1.unwrapped.manager")

          const errors = yield* Effect.forEach(
            [Name.setManager({ name, manager: accounts.carol.address }), Name.reclaim({ name })],
            (write) => Effect.flip(Write.prepare(write)).pipe(Effect.provide(layer))
          )

          assert.deepStrictEqual(errors.map((error) => [error._tag, error.reason._tag]), [
            ["AuthorizationError", "NotOwner"],
            ["AuthorizationError", "NotOwner"]
          ])
        }),
      { meta: { cases: ["M:A3"] } }
    )

    it.effect("refuses manager, reclaim and TTL writes on ENSv2 names", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")

        const errors = yield* Effect.forEach(
          [
            Name.setManager({ name, manager: accounts.bob.address }),
            Name.reclaim({ name }),
            Name.setTtl({ name, ttl: 60n })
          ],
          (write) => Effect.flip(Write.prepare(write)).pipe(Effect.provide(layer))
        )

        assert.deepStrictEqual(errors.map((error) => error.reason._tag), [
          "UnsupportedProtocol",
          "UnsupportedProtocol",
          "UnsupportedProtocol"
        ])
      }))
  })
})
