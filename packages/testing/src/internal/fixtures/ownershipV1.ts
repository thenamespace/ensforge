import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { labelhash, namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import { labelId } from "./builders/names.ts"
import { oldRegistryName, registerV1, v1Subname } from "./builders/v1.ts"
import { days, durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

/**
 * ENSv1 ownership: registrant and manager, subnames, expiry states and the 2017 registry.
 */
export const ownershipV1: ReadonlyArray<Fixture> = [
  {
    id: "v1.unwrapped",
    cases: ["M:A2", "O19", "M:D1", "T01", "M:E1", "M:E2", "M:E3"],
    tags: { kind: "v1-unwrapped", state: "registered" },
    unreserved: true,
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, { label: "v1-plain", owner: Accounts.alice, duration: durations.active })

      return { ...name, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])
      const registrant = yield* c.read(c.v1.baseRegistrar, "ownerOf", [labelId("v1-plain")])

      yield* c.expect("manager", owner, Accounts.alice.address)
      yield* c.expect("registrant", registrant, Accounts.alice.address)
    })
  },
  {
    id: "v1.unwrapped.manager",
    cases: ["M:A3", "M:D2", "M:D3"],
    tags: { kind: "v1-unwrapped", state: "registered", roles: "registrant-not-manager" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, { label: "v1-managed", owner: Accounts.alice, duration: durations.active })

      yield* c.call(c.v1.registry, "setOwner", [name.node, Accounts.bob.address], { account: Accounts.alice })

      return { ...name, registrant: Accounts.alice.address, manager: Accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const manager = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])
      const registrant = yield* c.read(c.v1.baseRegistrar, "ownerOf", [labelId("v1-managed")])

      yield* c.expect("manager", manager, facts["manager"])
      yield* c.expect("registrant", registrant, facts["registrant"])
    })
  },
  {
    id: "v1.unwrapped.transferred",
    cases: ["O03"],
    tags: { kind: "v1-unwrapped", state: "registered", roles: "transferred-without-reclaim" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, { label: "v1-handoff", owner: Accounts.alice, duration: durations.active })

      yield* c.call(
        c.v1.baseRegistrar,
        "transferFrom",
        [Accounts.alice.address, Accounts.bob.address, labelId("v1-handoff")],
        { account: Accounts.alice }
      )

      return { ...name, registrant: Accounts.bob.address, manager: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const manager = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])
      const registrant = yield* c.read(c.v1.baseRegistrar, "ownerOf", [labelId("v1-handoff")])

      yield* c.expect("manager", manager, Accounts.alice.address)
      yield* c.expect("registrant", registrant, Accounts.bob.address)
    })
  },
  {
    id: "v1.unwrapped.registrar-only",
    cases: ["O04"],
    // Only a registrar controller can register without the registry: replayed as one.
    tags: { kind: "v1-unwrapped", state: "registered", roles: "no-manager", cheat: "impersonation" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const controller = c.v1.ethRegistrarController.address

      yield* c.cheat((client) => client.impersonateAccount({ address: controller }))
      yield* c.cheat((client) => client.setBalance({ address: controller, value: BigInt("10") ** BigInt("18") }))
      yield* c.call(
        c.v1.baseRegistrar,
        "registerOnly",
        [labelId("v1-orphan"), Accounts.alice.address, durations.active],
        { account: controller }
      )
      yield* c.cheat((client) => client.stopImpersonatingAccount({ address: controller }))

      return { name: "v1-orphan.eth", registrant: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const manager = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])
      const registrant = yield* c.read(c.v1.baseRegistrar, "ownerOf", [labelId("v1-orphan")])

      yield* c.expect("manager", manager, zeroAddress)
      yield* c.expect("registrant", registrant, Accounts.alice.address)
    })
  },
  {
    id: "v1.unwrapped.legacy-controller",
    cases: ["M:A2"],
    tags: { kind: "v1-unwrapped", state: "registered", controller: "2020" },
    prelaunch: Effect.fnUntraced(function*(c) {
      return yield* registerV1(c, {
        label: "v1-legacy",
        owner: Accounts.alice,
        duration: durations.active,
        controller: "legacy"
      })
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const node = namehash(String(facts["name"]))

      const resolver = yield* c.read(c.v1.registry, "resolver", [node])
      const addr = yield* c.read({ address: resolver, abi: Abis.v1.publicResolver }, "addr", [node])

      yield* c.expect("addr", addr, Accounts.alice.address)
    })
  },
  ...([
    ["v1.unwrapped.grace", "v1-grace", durations.v1Grace, ["M:A5", "T02", "G12"], "grace"],
    ["v1.unwrapped.premium", "v1-premium", durations.v1Premium, ["G14", "T02"], "premium"],
    ["v1.unwrapped.expired", "v1-expired", durations.expired, ["M:A6", "O05", "T01"], "expired"]
  ] as const).map(([id, label, duration, cases, state]): Fixture => ({
    id,
    cases,
    tags: { kind: "v1-unwrapped", state },
    prelaunch: Effect.fnUntraced(function*(c) {
      return yield* registerV1(c, { label, owner: Accounts.alice, duration })
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const now = yield* c.clock.now
      const expiry = BigInt(String(facts["expiry"]))
      const graceEnd = expiry + days(BigInt("90"))
      const premiumEnd = graceEnd + days(BigInt("21"))
      const inState = {
        grace: now >= expiry && now < graceEnd,
        premium: now >= graceEnd && now < premiumEnd,
        expired: now >= premiumEnd
      }[state]

      yield* c.expect(`${state} at ${now}`, inState, true)

      // The registry keeps the stale manager.
      const manager = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("stale manager", manager, Accounts.alice.address)
    })
  })),
  {
    id: "v1.subname",
    cases: ["M:A4", "H24"],
    tags: { kind: "v1-unwrapped", state: "registered", depth: "3" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const parent = yield* registerV1(c, { label: "v1-parent", owner: Accounts.alice, duration: durations.active })

      yield* v1Subname(c, {
        parent: parent.name,
        label: "sub",
        parentOwner: Accounts.alice,
        owner: Accounts.alice.address
      })
      const deep = yield* v1Subname(c, {
        parent: `sub.${parent.name}`,
        label: "deep",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address
      })

      return { name: deep.name, parent: `sub.${parent.name}`, owner: Accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("owner", owner, Accounts.bob.address)
    })
  },
  {
    id: "v1.subname.deleted",
    cases: ["O12"],
    tags: { kind: "v1-unwrapped", state: "deleted" },
    // Unreserved, ENSv2 does not serve the resolver the deleted record keeps.
    unreserved: true,
    prelaunch: Effect.fnUntraced(function*(c) {
      const parent = yield* registerV1(c, { label: "v1-cleared", owner: Accounts.alice, duration: durations.active })
      const sub = yield* v1Subname(c, {
        parent: parent.name,
        label: "gone",
        parentOwner: Accounts.alice,
        owner: Accounts.alice.address
      })

      yield* c.call(c.v1.registry, "setOwner", [sub.node, zeroAddress], { account: Accounts.alice })

      return { name: sub.name, resolver: sub.resolver }
    }),
    // Clearing the owner stores the registry itself: `owner` reads zero, but the record exists, so the name never
    // falls back to the old registry, and its resolver stays.
    check: Effect.fnUntraced(function*(c, facts) {
      const node = namehash(String(facts["name"]))

      const owner = yield* c.read(c.v1.registry, "owner", [node])
      const exists = yield* c.read(c.v1.registry, "recordExists", [node])
      const resolver = yield* c.read(c.v1.registry, "resolver", [node])

      yield* c.expect("owner", owner, zeroAddress)
      yield* c.expect("record exists", exists, true)
      yield* c.expect("resolver kept", resolver, factAddress(facts, "resolver"))
    })
  },
  {
    id: "v1.old-registry",
    cases: ["O01", "M:B2"],
    tags: { kind: "v1-old-registry", resolver: "2017" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const resolver = c.v1.legacy.publicResolver2017

      const name = yield* oldRegistryName(c, { label: "relic", owner: Accounts.alice, resolver: resolver.address })
      yield* c.call(resolver, "setAddr", [name.node, Accounts.alice.address], { account: Accounts.alice })

      return { ...name, owner: Accounts.alice.address, resolver: resolver.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const node = namehash(String(facts["name"]))

      const owner = yield* c.read(c.v1.registry, "owner", [node])
      const exists = yield* c.read(c.v1.registry, "recordExists", [node])

      yield* c.expect("owner via fallback", owner, Accounts.alice.address)
      yield* c.expect("record in current registry", exists, false)
    })
  },
  {
    id: "v1.old-registry.migrated",
    cases: ["O02"],
    tags: { kind: "v1-unwrapped", state: "migrated-from-old-registry" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const resolver = c.v1.legacy.publicResolver2018.address

      const name = yield* oldRegistryName(c, { label: "moved", owner: Accounts.alice, resolver })
      // The first write on the current registry: its parent there re-creates the name.
      yield* c.call(c.v1.root, "setSubnodeOwner", [labelhash("test"), Accounts.owner.address])
      yield* c.call(c.v1.registry, "setSubnodeOwner", [namehash("test"), labelhash("moved"), Accounts.bob.address])

      return { ...name, oldOwner: Accounts.alice.address, owner: Accounts.bob.address, oldResolver: resolver }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const node = namehash(String(facts["name"]))

      const owner = yield* c.read(c.v1.registry, "owner", [node])
      const stale = yield* c.read(c.v1.legacy.registry, "owner", [node])

      yield* c.expect("owner", owner, Accounts.bob.address)
      yield* c.expect("old registry owner", stale, Accounts.alice.address)
    })
  }
]
