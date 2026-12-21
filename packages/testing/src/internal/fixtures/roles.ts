import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { encodeAbiParameters, keccak256, labelhash, pad, toHex, zeroHash } from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress, FixtureError } from "../../Fixtures.ts"
import { labelId } from "./builders/names.ts"
import { registerV2, v2Subname } from "./builders/v2.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

// The storage word Solidity keeps a string of at most 31 bytes in: the bytes left-aligned, twice the length last.
const shortString = (value: string) => {
  const bytes = new TextEncoder().encode(value)

  return toHex(new Uint8Array([...bytes, ...new Uint8Array(31 - bytes.length), bytes.length * 2]))
}

/**
 * ENSv2 role states: a child of a registry on the UserRegistry implementation before contracts-v2 #505, which still
 * checks `renew` on the name (W39), and a name the LabelStore has no label for, known only by its labelhash.
 */
export const roles: ReadonlyArray<Fixture> = [
  {
    id: "v2.roles.previous-registry-child",
    cases: ["W39"],
    tags: { kind: "v2-native", state: "registered", registry: "previous-implementation", depth: "2" },
    v2: true,
    // `v2.registry.previous-implementation` mounts the previous implementation's registry under `v2-old-registry.eth`.
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2
      const registry = yield* c.read(v2.ethRegistry, "getSubregistry", ["v2-old-registry"])
      const now = yield* c.clock.now

      const child = yield* v2Subname(c, {
        registry,
        parent: "v2-old-registry.eth",
        label: "kid",
        admin: Accounts.alice,
        owner: Accounts.bob.address,
        roles: Roles.registryBitmaps.registration,
        expiry: now + durations.active
      })

      return { name: child.name, registry, owner: Accounts.bob.address, tokenId: child.tokenId }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const registry = { address: factAddress(facts, "registry"), abi: Abis.v2.userRegistry }

      const owner = yield* c.read(registry, "findOwner", ["kid"])
      yield* c.expect("owner", owner, Accounts.bob.address)

      const renewAdmin = yield* c.read(registry, "hasRootRoles", [Roles.registry.renewAdmin, Accounts.alice.address])
      yield* c.expect("alice can grant renew", renewAdmin, true)
    })
  },
  {
    id: "v2.unlabelled",
    cases: [],
    tags: { kind: "v2-native", state: "registered", label: "unknown" },
    v2: true,
    // Registering stores the label in the LabelStore; clearing its storage leaves the name known only by labelhash.
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2
      const label = "v2-unlabelled"
      const registered = yield* registerV2(c, { label, owner: Accounts.alice, duration: durations.active })

      const word = shortString(label)
      // The LabelStore keys a label by its labelhash with the version bits (the low 32) cleared.
      const storageId = labelId(label) & ~BigInt(0xffffffff)
      const slots = Arr.map(
        Arr.range(0, 7),
        (base) => keccak256(encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }], [storageId, BigInt(base)]))
      )
      const stored = yield* Effect.forEach(
        slots,
        (slot) => c.cheat((client) => client.getStorageAt({ address: v2.labelStore.address, slot }))
      )
      const slot = Arr.findFirst(Arr.zip(slots, stored), ([, value]) => value === word)
      if (slot._tag === "None") {
        return yield* new FixtureError({
          fixture: "v2.unlabelled",
          message: "the label's LabelStore slot is not found"
        })
      }
      yield* c.cheat((client) =>
        client.setStorageAt({ address: v2.labelStore.address, index: slot.value[0], value: pad(zeroHash) })
      )

      return {
        name: `[${labelhash(label).slice(2)}].eth`,
        label,
        owner: Accounts.alice.address,
        tokenId: registered.tokenId
      }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      const stored = yield* c.read(v2.labelStore, "getLabel", [labelId(String(facts["label"]))])
      yield* c.expect("label unknown", stored, "")

      const owner = yield* c.read(v2.ethRegistry, "findOwner", [String(facts["label"])])
      yield* c.expect("owner", owner, Accounts.alice.address)
    })
  }
]
