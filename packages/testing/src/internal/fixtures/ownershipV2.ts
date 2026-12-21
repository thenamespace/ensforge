import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { moduleDeployer } from "../deployer.ts"
import { labelId } from "./builders/names.ts"
import { registerV1 } from "./builders/v1.ts"
import { registerV2 } from "./builders/v2.ts"
import { days, durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

/**
 * The values of an ENSv2 registry's `getStatus`.
 */
export const registryStatus = { available: 0, reserved: 1, registered: 2 } as const

const lifecycle = (
  id: string,
  label: string,
  duration: bigint,
  expected: (typeof registryStatus)[keyof typeof registryStatus],
  cases: ReadonlyArray<string>,
  state: string
): Fixture => ({
  id,
  cases,
  tags: { kind: "v2-native", state },
  v2: true,
  postlaunch: Effect.fnUntraced(function*(c) {
    const name = yield* registerV2(c, { label, owner: Accounts.alice, duration })

    return { ...name, owner: Accounts.alice.address }
  }),
  check: Effect.fnUntraced(function*(c, facts) {
    const v2 = yield* c.v2

    const current = yield* c.read(v2.ethRegistry, "getStatus", [labelId(label)])
    yield* c.expect("status", current, expected)

    // Grace is the registrar's: the registry already reads AVAILABLE, the registrar refuses.
    if (state === "grace") {
      const available = yield* c.read(v2.ethRegistrar, "isAvailable", [label])
      yield* c.expect("registrable", available, false)
    }

    // An expired name keeps its last owner as `latestOwnerOf`, and its token ID.
    const latest = yield* c.read(v2.ethRegistry, "latestOwnerOf", [BigInt(String(facts["tokenId"]))])
    yield* c.expect("latest owner", latest, Accounts.alice.address)
  })
})

// A `.eth` name of Alice's whose `setResolver` role Carol holds. The roles a `.eth` owner can grant are all in the
// regeneration set: granting one gives the token a new ID.
const delegated = (id: string, label: string, cases: ReadonlyArray<string>, roles: string): Fixture => ({
  id,
  cases,
  tags: { kind: "v2-native", state: "registered", roles },
  v2: true,
  postlaunch: Effect.fnUntraced(function*(c) {
    const v2 = yield* c.v2

    const name = yield* registerV2(c, { label, owner: Accounts.alice, duration: durations.active })
    yield* c.call(v2.ethRegistry, "grantRoles", [name.tokenId, Roles.registry.setResolver, Accounts.carol.address], {
      account: Accounts.alice
    })
    const tokenId = yield* c.read(v2.ethRegistry, "findTokenId", [label])

    return { ...name, originalTokenId: name.tokenId, tokenId, delegate: Accounts.carol.address }
  }),
  check: Effect.fnUntraced(function*(c, facts) {
    const v2 = yield* c.v2

    const has = yield* c.read(v2.ethRegistry, "hasRoles", [
      BigInt(String(facts["tokenId"])),
      Roles.registry.setResolver,
      Accounts.carol.address
    ])

    yield* c.expect("carol can set the resolver", has, true)
    yield* c.expect("regenerated", facts["tokenId"] !== facts["originalTokenId"], true)
  })
})

/**
 * ENSv2 `.eth` ownership: the lifecycle, re-registration, roles and token regeneration, operators and reservations.
 */
export const ownershipV2: ReadonlyArray<Fixture> = [
  lifecycle(
    "v2.registered",
    "v2-plain",
    durations.active,
    registryStatus.registered,
    ["M:A14", "M:D1", "T04", "M:E1", "M:E3"],
    "registered"
  ),
  lifecycle("v2.grace", "v2-grace", durations.v2Grace, registryStatus.available, ["M:A15", "T05", "T04"], "grace"),
  lifecycle(
    "v2.expired",
    "v2-expired",
    durations.expired,
    registryStatus.available,
    ["M:A16", "O15", "W31", "W35"],
    "expired"
  ),
  {
    id: "v2.re-registered",
    cases: ["M:A17", "O17"],
    tags: { kind: "v2-native", state: "re-registered" },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV2(c, { label: "v2-again", owner: Accounts.alice, duration: durations.expired })

      return { name: name.name, firstTokenId: name.tokenId, firstOwner: Accounts.alice.address }
    }),
    afterTime: Effect.fnUntraced(function*(c) {
      const name = yield* registerV2(c, { label: "v2-again", owner: Accounts.bob, duration: durations.active })

      return { tokenId: name.tokenId, owner: Accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      const owner = yield* c.read(v2.ethRegistry, "findOwner", ["v2-again"])
      yield* c.expect("owner", owner, Accounts.bob.address)
      yield* c.expect("new token", facts["tokenId"] !== facts["firstTokenId"], true)

      const old = yield* c.read(v2.ethRegistry, "latestOwnerOf", [BigInt(String(facts["firstTokenId"]))])
      yield* c.expect("old token dead", old, zeroAddress)
    })
  },
  delegated("v2.roles", "v2-delegated", ["M:A24", "M:D7", "W27"], "delegated"),
  // Its own name for the write that revokes the delegate: the services lane never reverts, and `v2.roles` must keep
  // its delegate for the tests that read it.
  delegated("v2.roles.revocable", "v2-revocable", ["M:A24"], "delegated-revocable"),
  {
    id: "v2.regenerated",
    sepolia: true,
    cases: ["M:A25", "W24", "W25", "W36"],
    tags: { kind: "v2-native", state: "registered", token: "regenerated" },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const name = yield* registerV2(c, { label: "v2-regenerated", owner: Accounts.alice, duration: durations.active })
      const resource = yield* c.read(v2.ethRegistry, "getResource", [name.tokenId])
      // Granting a role in the regeneration set burns and re-mints the token under a new ID.
      yield* c.call(
        v2.ethRegistry,
        "grantRoles",
        [name.tokenId, Roles.registry.setSubregistry, Accounts.carol.address],
        { account: Accounts.alice }
      )
      const tokenId = yield* c.read(v2.ethRegistry, "findTokenId", ["v2-regenerated"])

      return { name: name.name, originalTokenId: name.tokenId, tokenId, resource }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      yield* c.expect("token regenerated", facts["tokenId"] !== facts["originalTokenId"], true)

      const resource = yield* c.read(v2.ethRegistry, "getResource", [BigInt(String(facts["tokenId"]))])
      yield* c.expect("resource stable", resource, facts["resource"])
    })
  },
  {
    id: "v2.operator",
    cases: ["W28", "M:D4"],
    tags: { kind: "v2-native", state: "registered", roles: "operator" },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const name = yield* registerV2(c, { label: "v2-operated", owner: Accounts.carol, duration: durations.active })
      yield* c.call(v2.ethRegistry, "setApprovalForAll", [Accounts.operator.address, true], {
        account: Accounts.carol
      })

      return { ...name, owner: Accounts.carol.address, operator: Accounts.operator.address }
    }),
    check: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const approved = yield* c.read(v2.ethRegistry, "isApprovedForAll", [
        Accounts.carol.address,
        Accounts.operator.address
      ])

      yield* c.expect("operator", approved, true)
    })
  },
  {
    id: "v2.reserved",
    cases: ["M:A23", "O18", "M:B8", "O30"],
    tags: { kind: "v2-reserved", state: "reserved" },
    v2: true,
    // Premigration (mainnet phase 2): an ENSv1 name reserved on ENSv2 until its v1 expiry plus the premigration
    // bonus, resolved through the ENSv1 bridge. Before the launch the ENSv2 deployer owns the BatchRegistrar.
    prelaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const name = yield* registerV1(c, { label: "v1-premigrated", owner: Accounts.alice, duration: durations.active })
      const reservedUntil = name.expiry + BigInt("1") + days(BigInt("62"))
      yield* c.call(
        v2.batchRegistrar,
        "batchRegister",
        [zeroAddress, v2.ensV1Resolver.address, ["v1-premigrated"], [reservedUntil]],
        { account: moduleDeployer("ensV2") }
      )

      return { ...name, owner: Accounts.alice.address, reservedUntil }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      const current = yield* c.read(v2.ethRegistry, "getStatus", [labelId("v1-premigrated")])
      yield* c.expect("status", current, registryStatus.reserved)

      const resolver = yield* c.read(v2.ethRegistry, "getResolver", ["v1-premigrated"])
      yield* c.expect("bridge resolver", resolver, v2.ensV1Resolver.address)

      const expiry = yield* c.read(v2.ethRegistry, "findExpiry", ["v1-premigrated"])
      yield* c.expect("expiry", expiry, facts["reservedUntil"])
    })
  }
]
