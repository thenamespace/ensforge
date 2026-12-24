import { assert } from "@effect/vitest"
import { Abis, Fuses } from "@ensforge/contracts"
import { Records, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, namehash, zeroAddress } from "viem"

import { subnameSigner, v1Record } from "./subname.test-utils.ts"

DevnetTest.layer(Mainnet, { isolate: true })("Subname.create with upsert on the Mainnet devnet", (it) => {
  it.effect(
    "upserts an existing ENSv1 subname keeping its owner, and refuses a create over it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v1.wrapped.sub")

        const taken = yield* Effect.flip(Write.prepare(Subname.create({ name, resolver: null })))
          .pipe(Effect.provide(layer))
        yield* Write.send(Subname.create({ name, resolver: null, upsert: true })).pipe(Effect.provide(layer))
        const record = yield* v1Record(name)

        assert.strictEqual(taken.reason._tag, "NameNotAvailable")
        assert.strictEqual(record.wrapper.owner, Accounts.bob.address)
        assert.strictEqual(record.resolver, zeroAddress)
      }),
    { meta: { cases: ["M:A9"] } }
  )

  it.effect("refuses an upsert to the zero address, to an earlier expiry and past the longest expiry", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("v1.wrapped.sub")
      const { wrapper: { expiry } } = yield* v1Record(name)
      const refusal = (options: Pick<Subname.create.Options, "owner" | "expiry">) =>
        Effect.flip(Write.prepare(Subname.create({ name, upsert: true, ...options }))).pipe(
          Effect.map((error) => error.reason._tag),
          Effect.provide(layer)
        )

      const nobody = yield* refusal({ owner: zeroAddress })
      const earlier = yield* refusal({ expiry: expiry - 1n })
      const tooLate = yield* refusal({ expiry: 2n ** 64n })

      assert.deepStrictEqual([nobody, earlier, tooLate], ["InvalidAddress", "InvalidExpiry", "InvalidExpiry"])
    }))

  it.effect("gives a subname away with a new resolver and records in one upsert", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { facts } = yield* l1.fixtures.byId("v1.subname")
      const { name: wrapped } = yield* l1.fixtures.byId("v1.wrapped")
      const resolver = l1.ensV1.publicResolver.address

      const given = yield* Effect.forEach([`gift.${String(facts["parent"])}`, `gift.${wrapped}`], (name) =>
        Effect.gen(function*() {
          yield* Write.send(Subname.create({ name, resolver: null }))
          yield* Write.send(
            Subname.create({
              name,
              owner: Accounts.carol.address,
              resolver,
              records: { texts: { url: "https://gift.example" } },
              upsert: true
            })
          )
          const { registryOwner, wrapper } = yield* v1Record(name)
          const text = yield* Records.getText({ name, key: "url" })

          return { registryOwner, holder: wrapper.owner, text }
        })).pipe(Effect.provide(layer))

      assert.deepStrictEqual(given, [
        { registryOwner: Accounts.carol.address, holder: zeroAddress, text: "https://gift.example" },
        {
          registryOwner: l1.ensV1.nameWrapper.address,
          holder: Accounts.carol.address,
          text: "https://gift.example"
        }
      ])
    }))

  it.effect("emancipates a subname whose NameWrapper expiry has passed until its parent's expiry", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* subnameSigner(Accounts.alice)
      const { name: parent } = yield* l1.fixtures.byId("v1.wrapped.locked")
      const name = `zero.${parent}`
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV1.nameWrapper.address,
        data: encodeFunctionData({
          abi: Abis.v1.nameWrapper,
          functionName: "setSubnodeOwner",
          args: [namehash(parent), "zero", Accounts.bob.address, 0, 0n]
        })
      })

      yield* Write.send(Subname.create({ name, upsert: true, fuses: ["parentCannotControl"] }))
        .pipe(Effect.provide(layer))
      const { wrapper } = yield* v1Record(name)
      const parentRecord = yield* v1Record(parent)

      assert.deepStrictEqual(wrapper, {
        owner: Accounts.bob.address,
        fuses: Fuses.nameWrapper.parentCannotControl,
        expiry: parentRecord.wrapper.expiry
      })
    }))

  it.effect(
    "refuses an ENSv2 upsert that changes the owner",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* subnameSigner(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.subnames")

        const refused = yield* Effect.flip(
          Write.prepare(Subname.create({ name, owner: Accounts.carol.address, upsert: true }))
        ).pipe(Effect.provide(layer))

        assert.strictEqual(refused.reason._tag, "UnsupportedProtocol")
      }),
    { meta: { cases: ["M:A18"] } }
  )
})
