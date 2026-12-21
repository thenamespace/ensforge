import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import { setV1Records } from "./builders/records.ts"
import { registerV1 } from "./builders/v1.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"
import { coins } from "./values.ts"

/**
 * The ContractNamer mock, which names `user2` and has no `owner()`, and a name pointing at it. Only the ENSv2
 * adapter lets a ContractNamer set the contract's `addr.reverse` name.
 */
export const contractNamer: ReadonlyArray<Fixture> = [
  {
    id: "primary.contract-namer",
    cases: ["P31"],
    tags: { kind: "primary", reverse: "none", account: "contract-namer" },
    v2: true,
    prelaunch: Effect.fnUntraced(function*(c) {
      const contract = c.mocks.wallets.contractNamer
      const name = yield* registerV1(c, { label: "rev-namer", owner: Accounts.user2, duration: durations.active })

      yield* setV1Records(c, {
        resolver: name.resolver,
        node: name.node,
        from: Accounts.user2,
        records: { addresses: [[coins.eth, contract.address]] }
      })

      return { name: name.name, address: contract.address, namer: Accounts.user2.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const contract = { address: factAddress(facts, "address"), abi: Abis.v2.contractNamer }

      yield* c.expect("namer", yield* c.read(contract, "isContractNamer", [factAddress(facts, "namer")]), true)
    })
  }
]
