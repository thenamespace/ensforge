import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { getAddress, sliceHex } from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress, FixtureError } from "../../Fixtures.ts"
import { mountUserRegistry, registerV2 } from "./builders/v2.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

// ERC-1967's implementation slot.
const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"

/**
 * ENSv2 registries for the `Registry` writes: a name whose subregistry runs the UserRegistry implementation before
 * contracts-v2 #505, which no later implementation accepts an upgrade from (KL-23).
 */
export const registries: ReadonlyArray<Fixture> = [
  {
    id: "v2.registry.previous-implementation",
    cases: ["M:A26"],
    tags: { kind: "v2-native", state: "registered", registry: "previous-implementation" },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2
      const previous = v2.previousUserRegistryImplementation
      if (previous === null) {
        return yield* new FixtureError({
          fixture: "v2.registry.previous-implementation",
          message: "the devnet has no previous UserRegistry implementation"
        })
      }

      const parent = yield* registerV2(c, {
        label: "v2-old-registry",
        owner: Accounts.alice,
        duration: durations.active
      })
      const registry = yield* mountUserRegistry(c, {
        parent: parent.name,
        parentRegistry: v2.ethRegistry.address,
        parentTokenId: parent.tokenId,
        owner: Accounts.alice,
        implementation: previous.address
      })

      return { name: parent.name, registry, implementation: previous.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const word = yield* c.cheat((client) =>
        client.getStorageAt({ address: factAddress(facts, "registry"), slot: implementationSlot })
      )
      yield* c.expect("implementation", getAddress(sliceHex(word ?? "0x", 12)), facts["implementation"])

      const v2 = yield* c.v2
      const mounted = yield* c.read(v2.ethRegistry, "getSubregistry", ["v2-old-registry"])
      yield* c.expect("mounted", mounted, facts["registry"])

      const owner = yield* c.read(
        { address: factAddress(facts, "registry"), abi: Abis.v2.userRegistry },
        "hasRootRoles",
        [Roles.registry.registrar, Accounts.alice.address]
      )
      yield* c.expect("owner holds the registrar role", owner, true)
    })
  }
]
