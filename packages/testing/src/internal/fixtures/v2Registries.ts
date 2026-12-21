import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { maxUint64, zeroAddress } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import { labelId } from "./builders/names.ts"
import { mountUserRegistry, registerV2, v2Subname } from "./builders/v2.ts"
import type * as Context from "./Context.ts"
import { days, durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"
import { registryStatus } from "./ownershipV2.ts"

// A registered `label.eth` with a UserRegistry mounted under it, both held by `owner`.
const parentWithRegistry = Effect.fnUntraced(function*(c: Context.Context, label: string, owner: PrivateKeyAccount) {
  const v2 = yield* c.v2

  const parent = yield* registerV2(c, { label, owner, duration: durations.active })
  const registry = yield* mountUserRegistry(c, {
    parent: parent.name,
    parentRegistry: v2.ethRegistry.address,
    parentTokenId: parent.tokenId,
    owner
  })

  return { ...parent, registry }
})

/**
 * ENSv2 names below `.eth`: user registries several levels deep, unregistered and lapsed names, one registry under
 * two names, and a registry its parent replaced.
 */
export const v2Registries: ReadonlyArray<Fixture> = [
  {
    id: "v2.subnames",
    sepolia: true,
    cases: ["M:A18", "H24"],
    tags: { kind: "v2-native", state: "registered", depth: "3" },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const parent = yield* parentWithRegistry(c, "v2-parent", Accounts.alice)
      const sub = yield* v2Subname(c, {
        registry: parent.registry,
        parent: parent.name,
        label: "sub",
        admin: Accounts.alice,
        owner: Accounts.alice.address,
        roles: Roles.enhancedAccessControl.allRoles,
        expiry: maxUint64
      })
      const subRegistry = yield* mountUserRegistry(c, {
        parent: sub.name,
        parentRegistry: parent.registry,
        parentTokenId: sub.tokenId,
        owner: Accounts.alice
      })
      const now = yield* c.clock.now
      const deep = yield* v2Subname(c, {
        registry: subRegistry,
        parent: sub.name,
        label: "deep",
        admin: Accounts.alice,
        owner: Accounts.bob.address,
        roles: Roles.registryBitmaps.registration,
        expiry: now + days(BigInt("2") * BigInt("365"))
      })

      return {
        name: deep.name,
        owner: Accounts.bob.address,
        registry: subRegistry,
        parentRegistry: parent.registry,
        tokenId: deep.tokenId
      }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(
        { address: factAddress(facts, "registry"), abi: Abis.v2.userRegistry },
        "findOwner",
        ["deep"]
      )

      yield* c.expect("owner", owner, Accounts.bob.address)
    })
  },
  ...([
    ["v2.unregistered", "gone", ["M:A19", "O16"], "unregistered", registryStatus.available, false],
    ["v2.unregistered.renewed", "revived", ["O14"], "revived-reserved", registryStatus.reserved, true]
  ] as const).map(([id, label, cases, state, expected, renew]): Fixture => ({
    id,
    cases,
    tags: { kind: "v2-native", state },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const parent = yield* parentWithRegistry(c, `v2-${label}-parent`, Accounts.alice)
      const registry = { address: parent.registry, abi: Abis.v2.userRegistry }
      const account = { account: Accounts.alice }

      const sub = yield* v2Subname(c, {
        registry: parent.registry,
        parent: parent.name,
        label,
        admin: Accounts.alice,
        owner: Accounts.bob.address,
        roles: Roles.registryBitmaps.registration,
        expiry: maxUint64
      })
      yield* c.call(registry, "unregister", [sub.tokenId], account)

      // A root renewal revives an unregistered name, but only as RESERVED.
      if (renew) {
        const now = yield* c.clock.now
        yield* c.call(registry, "renew", [sub.tokenId, durations.active + now], account)
      }

      return { name: sub.name, registry: parent.registry }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const registry = { address: factAddress(facts, "registry"), abi: Abis.v2.userRegistry }

      const current = yield* c.read(registry, "getStatus", [labelId(label)])
      yield* c.expect("status", current, expected)

      const resolver = yield* c.read(registry, "getResolver", [label])
      yield* c.expect("resolver cleared", resolver, zeroAddress)
    })
  })),
  {
    id: "v2.reserved.lapsed",
    cases: ["O13"],
    tags: { kind: "v2-native", state: "reserved-past-expiry" },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const parent = yield* parentWithRegistry(c, "v2-lapsed-parent", Accounts.alice)
      const now = yield* c.clock.now

      yield* c.call(
        { address: parent.registry, abi: Abis.v2.userRegistry },
        "register",
        ["held", zeroAddress, zeroAddress, zeroAddress, BigInt("0"), now + days(BigInt("1"))],
        { account: Accounts.alice }
      )

      return { name: `held.${parent.name}`, registry: parent.registry }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const registry = { address: factAddress(facts, "registry"), abi: Abis.v2.userRegistry }
      const now = yield* c.clock.now

      const expiry = yield* c.read(registry, "findExpiry", ["held"])
      yield* c.expect("past expiry", expiry < now, true)

      const current = yield* c.read(registry, "getStatus", [labelId("held")])
      yield* c.expect("status", current, registryStatus.available)
    })
  },
  {
    id: "v2.linked",
    cases: ["O20", "O21", "O22"],
    tags: { kind: "v2-native", state: "registered", registry: "linked" },
    v2: true,
    // One registry mounted under two names: `x.a.v2-link.eth` (canonical) and `x.alias.v2-link.eth`.
    postlaunch: Effect.fnUntraced(function*(c) {
      const parent = yield* parentWithRegistry(c, "v2-link", Accounts.alice)

      const a = yield* v2Subname(c, {
        registry: parent.registry,
        parent: parent.name,
        label: "a",
        admin: Accounts.alice,
        owner: Accounts.alice.address,
        roles: Roles.enhancedAccessControl.allRoles,
        expiry: maxUint64
      })
      const shared = yield* mountUserRegistry(c, {
        parent: a.name,
        parentRegistry: parent.registry,
        parentTokenId: a.tokenId,
        owner: Accounts.alice
      })
      yield* v2Subname(c, {
        registry: parent.registry,
        parent: parent.name,
        label: "alias",
        admin: Accounts.alice,
        owner: Accounts.alice.address,
        roles: Roles.enhancedAccessControl.allRoles,
        expiry: maxUint64,
        subregistry: shared
      })
      const child = yield* v2Subname(c, {
        registry: shared,
        parent: a.name,
        label: "x",
        admin: Accounts.alice,
        owner: Accounts.bob.address,
        roles: Roles.registryBitmaps.registration,
        expiry: maxUint64
      })

      return { name: child.name, alias: `x.alias.${parent.name}`, registry: shared }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(
        { address: factAddress(facts, "registry"), abi: Abis.v2.userRegistry },
        "findOwner",
        ["x"]
      )

      yield* c.expect("owner", owner, Accounts.bob.address)
    })
  },
  {
    id: "v2.replaced-subregistry",
    cases: ["O23"],
    tags: { kind: "v2-native", state: "registered", registry: "replaced" },
    v2: true,
    // `old.v2-replaced.eth` lives in a registry the parent no longer mounts.
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2
      const parent = yield* parentWithRegistry(c, "v2-replaced", Accounts.alice)

      yield* v2Subname(c, {
        registry: parent.registry,
        parent: parent.name,
        label: "old",
        admin: Accounts.alice,
        owner: Accounts.bob.address,
        roles: Roles.registryBitmaps.registration,
        expiry: maxUint64
      })
      const tokenId = yield* c.read(v2.ethRegistry, "findTokenId", ["v2-replaced"])
      const replacement = yield* mountUserRegistry(c, {
        parent: parent.name,
        salt: `${parent.name}:replacement`,
        parentRegistry: v2.ethRegistry.address,
        parentTokenId: tokenId,
        owner: Accounts.alice
      })

      return { name: `old.${parent.name}`, staleRegistry: parent.registry, registry: replacement }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      const mounted = yield* c.read(v2.ethRegistry, "getSubregistry", ["v2-replaced"])
      yield* c.expect("mounted", mounted, facts["registry"])

      const stale = yield* c.read(
        { address: factAddress(facts, "staleRegistry"), abi: Abis.v2.userRegistry },
        "findOwner",
        ["old"]
      )
      yield* c.expect("stale child", stale, Accounts.bob.address)
    })
  }
]
