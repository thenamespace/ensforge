import * as Effect from "effect/Effect"
import { namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { moduleDeployer } from "../deployer.ts"
import { registerV1 } from "./builders/v1.ts"
import { days, durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

/**
 * An ENSv1 name ENSv2 reserved for it, so ENSv2 resolves it through its ENSv1 bridge (`ENSV1Resolver`), whose ENSv1
 * resolver is the ENSv2 bridge (`ENSV2Resolver`): each bridge sends the name back to the other.
 */
export const fallbackLoop: ReadonlyArray<Fixture> = [
  {
    id: "v2.reserved.fallback-loop",
    cases: ["O24"],
    tags: { kind: "v2-reserved", resolver: "fallback-loop" },
    v2: true,
    prelaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const name = yield* registerV1(c, { label: "v1-loop", owner: Accounts.alice, duration: durations.active })
      yield* c.call(
        v2.batchRegistrar,
        "batchRegister",
        [zeroAddress, v2.ensV1Resolver.address, ["v1-loop"], [name.expiry + BigInt("1") + days(BigInt("62"))]],
        { account: moduleDeployer("ensV2") }
      )
      yield* c.call(c.v1.registry, "setResolver", [namehash(name.name), v2.ensV2Resolver.address], {
        account: Accounts.alice
      })

      return { ...name, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      const v1Resolver = yield* c.read(c.v1.registry, "resolver", [namehash(String(facts["name"]))])
      const v2Resolver = yield* c.read(v2.ethRegistry, "getResolver", ["v1-loop"])

      yield* c.expect("ENSv1 resolver", v1Resolver, v2.ensV2Resolver.address)
      yield* c.expect("ENSv2 resolver", v2Resolver, v2.ensV1Resolver.address)
    })
  }
]
