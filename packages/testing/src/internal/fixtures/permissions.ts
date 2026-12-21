import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Effect from "effect/Effect"
import { namehash } from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import { registerV1 } from "./builders/v1.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

/**
 * Names whose ENSv1 registry owner is a contract account: alice's HCA (`account.hca`) and the Ownable mock, so the
 * access matrix sees contract accounts that hold a name, not only strangers.
 */
export const permissions: ReadonlyArray<Fixture> = [
  {
    id: "account.hca.manager",
    cases: ["M:D9"],
    tags: { kind: "account", account: "hca-manager" },
    v2: true,
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, { label: "hca-held", owner: Accounts.alice, duration: durations.active })

      return { name: name.name, registrant: Accounts.alice.address }
    }),
    // After `account.hca` deploys alice's HCA: the same factory and salt give its address.
    postlaunch: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2
      const { standaloneFactory, standaloneImplementation } = v2.hca
      const salt = yield* c.read(standaloneFactory, "deploymentSalt", [
        Accounts.alice.address,
        standaloneImplementation.address,
        BigInt("0")
      ])
      const proxyLogic = yield* c.read(v2.verifiableFactory, "proxyLogic", [])
      const hca = VerifiableProxy.predictAddress({
        factory: { address: v2.verifiableFactory.address, proxyLogic },
        deployer: standaloneFactory.address,
        salt
      })

      yield* c.call(c.v1.registry, "setOwner", [namehash(String(facts["name"])), hca], { account: Accounts.alice })

      return { manager: hca }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const { hca } = yield* c.v2
      const manager = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])
      const owner = yield* c.read(hca.standaloneFactory, "hcaOwners", [factAddress(facts, "manager")])

      yield* c.expect("manager", manager, facts["manager"])
      yield* c.expect("HCA owner", owner, Accounts.alice.address)
    })
  },
  {
    id: "account.contract.manager",
    cases: ["M:D10"],
    tags: { kind: "account", account: "contract-manager" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const contract = c.mocks.wallets.ownable.address
      const name = yield* registerV1(c, { label: "contract-held", owner: Accounts.alice, duration: durations.active })
      yield* c.call(c.v1.registry, "setOwner", [name.node, contract], { account: Accounts.alice })

      return { name: name.name, registrant: Accounts.alice.address, manager: contract }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const manager = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("manager", manager, facts["manager"])
    })
  }
]
