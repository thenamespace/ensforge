import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, labelhash, namehash } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import * as Accounts from "../../Accounts.ts"
import { factAddress, type Facts } from "../../Fixtures.ts"
import { setV1Records } from "./builders/records.ts"
import { registerV1 } from "./builders/v1.ts"
import type * as Context from "./Context.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"
import { coins } from "./values.ts"

// A forward name `label.eth` whose ETH address is `address`.
const forward = Effect.fnUntraced(function*(
  c: Context.Context,
  label: string,
  owner: PrivateKeyAccount,
  address: Address
) {
  const name = yield* registerV1(c, { label, owner, duration: durations.active })

  yield* setV1Records(c, {
    resolver: name.resolver,
    node: name.node,
    from: owner,
    records: { addresses: [[coins.eth, address]] }
  })

  return name.name
})

// Reads the `addr.reverse` name of the fixture's `address` through whichever resolver its reverse node has: the
// registry falls back to the 2017 registry for nodes it never wrote.
const checkReverse = Effect.fnUntraced(function*(c: Context.Context, facts: Facts) {
  const address = factAddress(facts, "address")
  const node = namehash(`${address.slice(2).toLowerCase()}.addr.reverse`)

  const resolver = yield* c.read(c.v1.registry, "resolver", [node])
  const name = yield* c.read({ address: resolver, abi: Abis.v1.publicResolver }, "name", [node])

  yield* c.expect("addr.reverse name", name, facts["reverseName"])
})

/**
 * Primary names through every reverse generation, plus mismatching and contract ones.
 */
export const primary: ReadonlyArray<Fixture> = [
  {
    id: "primary.addr-reverse",
    cases: ["M:C3", "P02"],
    tags: { kind: "primary", reverse: "addr.reverse" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* forward(c, "rev-alice", Accounts.alice, Accounts.alice.address)

      yield* c.call(c.v1.reverseRegistrar, "setName", [name], { account: Accounts.alice })

      return { name, address: Accounts.alice.address, reverseName: name }
    }),
    check: checkReverse
  },
  {
    id: "primary.default-reverse",
    cases: ["M:C3", "P05", "P09"],
    tags: { kind: "primary", reverse: "default.reverse" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* forward(c, "rev-bob", Accounts.bob, Accounts.bob.address)

      yield* c.call(c.v1.defaultReverseRegistrar, "setName", [name], { account: Accounts.bob })

      return { name, address: Accounts.bob.address, defaultName: name }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const name = yield* c.read(c.v1.defaultReverseRegistrar, "nameForAddr", [Accounts.bob.address])

      yield* c.expect("default.reverse name", name, facts["defaultName"])
    })
  },
  {
    id: "primary.both",
    cases: ["P01"],
    tags: { kind: "primary", reverse: "both" },
    // `addr.reverse` takes priority over `default.reverse`.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* forward(c, "rev-carol", Accounts.carol, Accounts.carol.address)
      const fallback = yield* forward(c, "rev-carol-default", Accounts.carol, Accounts.carol.address)

      yield* c.call(c.v1.reverseRegistrar, "setName", [name], { account: Accounts.carol })
      yield* c.call(c.v1.defaultReverseRegistrar, "setName", [fallback], { account: Accounts.carol })

      return { name, address: Accounts.carol.address, reverseName: name, defaultName: fallback }
    }),
    check: checkReverse
  },
  {
    id: "primary.mismatch",
    cases: ["P08"],
    tags: { kind: "primary", reverse: "addr.reverse", forward: "mismatch" },
    // The operator claims `v1-plain.eth`, whose address is alice's.
    prelaunch: Effect.fnUntraced(function*(c) {
      yield* c.call(c.v1.reverseRegistrar, "setName", ["v1-plain.eth"], { account: Accounts.operator })

      return { name: "v1-plain.eth", address: Accounts.operator.address, reverseName: "v1-plain.eth" }
    }),
    check: checkReverse
  },
  {
    id: "primary.not-normalized",
    cases: ["P07"],
    tags: { kind: "primary", reverse: "addr.reverse", forward: "not-normalized" },
    prelaunch: Effect.fnUntraced(function*(c) {
      yield* forward(c, "rev-approved", Accounts.approved, Accounts.approved.address)

      yield* c.call(c.v1.reverseRegistrar, "setName", ["Rev-Approved.eth"], { account: Accounts.approved })

      return { name: "rev-approved.eth", address: Accounts.approved.address, reverseName: "Rev-Approved.eth" }
    }),
    check: checkReverse
  },
  {
    id: "primary.contract",
    cases: ["P22", "M:D10"],
    tags: { kind: "primary", reverse: "addr.reverse", account: "ownable-contract" },
    // `user` owns the Ownable mock and names it.
    prelaunch: Effect.fnUntraced(function*(c) {
      const contract = c.mocks.wallets.ownable.address
      const name = yield* forward(c, "rev-contract", Accounts.user, contract)

      yield* c.call(
        c.v1.reverseRegistrar,
        "setNameForAddr",
        [contract, Accounts.user.address, c.v1.publicResolver.address, name],
        { account: Accounts.user }
      )

      return { name, address: contract, reverseName: name }
    }),
    check: checkReverse
  },
  {
    id: "primary.reverse-2017",
    cases: ["M:C3", "P04", "P11"],
    tags: { kind: "primary", reverse: "2017" },
    // Claimed on the 2017 registry, whose `addr.reverse` the 2017 registrar owns. The current registry falls back
    // to it for this reverse node.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* forward(c, "rev-2017", Accounts.user2, Accounts.user2.address)

      yield* c.call(c.v1.legacy.reverseRegistrar2017, "setName", [name], { account: Accounts.user2 })

      return { name, address: Accounts.user2.address, reverseName: name }
    }),
    check: checkReverse
  },
  {
    id: "primary.reverse-2020",
    cases: ["M:C3"],
    tags: { kind: "primary", reverse: "2020" },
    // `reverse`'s owner hands `addr.reverse` back to the 2020 registrar for one claim, as it was before 2023, then
    // returns it.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* forward(c, "rev-2020", Accounts.user, Accounts.user.address)
      const addrReverse = [namehash("reverse"), labelhash("addr")] as const

      yield* c.call(c.v1.registry, "setSubnodeOwner", [...addrReverse, c.v1.legacy.reverseRegistrar2020.address])
      yield* c.call(c.v1.legacy.reverseRegistrar2020, "setName", [name], { account: Accounts.user })
      yield* c.call(c.v1.registry, "setSubnodeOwner", [...addrReverse, c.v1.reverseRegistrar.address])

      return { name, address: Accounts.user.address, reverseName: name }
    }),
    check: checkReverse
  },
  {
    id: "primary.at-registration",
    cases: ["P26"],
    tags: { kind: "primary", reverse: "addr.reverse", source: "registration" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, {
        label: "rev-registered",
        owner: Accounts.nameOwner,
        duration: durations.active,
        reverseRecord: 1
      })

      return { name: name.name, address: Accounts.nameOwner.address, reverseName: name.name }
    }),
    check: checkReverse
  }
]
