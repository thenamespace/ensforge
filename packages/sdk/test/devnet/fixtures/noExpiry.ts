import { Abis, Roles } from "@ensforge/contracts"
import * as Effect from "effect/Effect"
import { maxUint64 } from "viem"

import { accounts } from "../accounts.ts"
import { mountUserRegistry, registerV2, v2Subname } from "./builders/v2.ts"
import { durations } from "./durations.ts"
import { factAddress, type Fixture } from "./Fixture.ts"

/**
 * An ENSv2 subname registered until `MAX_EXPIRY` (`type(uint64).max`), the registries' "never expires".
 *
 * @internal
 */
export const noExpiry: ReadonlyArray<Fixture> = [
  {
    id: "v2.subname.no-expiry",
    cases: ["T13"],
    tags: { kind: "v2-native", state: "registered", expiry: "max" },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const parent = yield* registerV2(c, { label: "v2-forever", owner: accounts.alice, duration: durations.active })
      const registry = yield* mountUserRegistry(c, {
        parent: parent.name,
        parentRegistry: v2.ethRegistry.address,
        parentTokenId: parent.tokenId,
        owner: accounts.alice
      })
      const sub = yield* v2Subname(c, {
        registry,
        parent: parent.name,
        label: "forever",
        admin: accounts.alice,
        owner: accounts.bob.address,
        roles: Roles.registryBitmaps.registration,
        expiry: maxUint64
      })

      return { name: sub.name, owner: accounts.bob.address, registry }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const expiry = yield* c.read(
        { address: factAddress(facts, "registry"), abi: Abis.v2.userRegistry },
        "findExpiry",
        ["forever"]
      )

      yield* c.expect("expiry", expiry, maxUint64)
    })
  }
]
