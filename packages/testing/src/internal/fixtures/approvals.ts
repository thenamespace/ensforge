import * as Abis from "@ensforge/contracts/Abis"
import * as Fuses from "@ensforge/contracts/Fuses"
import * as Effect from "effect/Effect"
import { hexToBigInt, namehash } from "viem"

import * as Accounts from "../../Accounts.ts"
import { l2Name, registerLineaName } from "./builders/l2.ts"
import { durations } from "./durations.ts"
import type { L2Fixture } from "./Fixture.ts"

/**
 * Token approvals on the L2s: a Linea name whose approval `cannotApprove` froze, as `v1.wrapped.locked.cannot-approve`
 * on Ethereum.
 */
export const approvals: ReadonlyArray<L2Fixture> = [
  l2Name({
    id: "namespaces.linea.cannot-approve",
    chain: "linea",
    cases: ["N24"],
    tags: { namespace: "linea", state: "locked", approval: "frozen" },
    // The approval is set first, then frozen by burning CANNOT_APPROVE.
    register: Effect.fnUntraced(function*(c) {
      const { nameWrapper } = yield* c.family("linea")
      const wrapper = { address: nameWrapper.address, abi: Abis.v1.nameWrapper }
      const name = "frozen.linea.eth"
      const node = namehash(name)

      yield* registerLineaName(c, {
        label: "frozen",
        owner: Accounts.alice.address,
        duration: durations.active,
        fuses: Fuses.nameWrapper.cannotUnwrap
      })
      yield* c.call(wrapper, "approve", [Accounts.approved.address, hexToBigInt(node)], { account: Accounts.alice })
      yield* c.call(wrapper, "setFuses", [node, Fuses.nameWrapper.cannotApprove], { account: Accounts.alice })

      return { name, owner: Accounts.alice.address, approved: Accounts.approved.address }
    }),
    owner: Effect.fnUntraced(function*(c, facts) {
      const { nameWrapper } = yield* c.family("linea")
      const wrapper = { address: nameWrapper.address, abi: Abis.v1.nameWrapper }
      const tokenId = hexToBigInt(namehash(String(facts["name"])))
      const [owner, fuses] = yield* c.read(wrapper, "getData", [tokenId])
      const approved = yield* c.read(wrapper, "getApproved", [tokenId])

      yield* c.expect("approved", approved, facts["approved"])
      yield* c.expect("cannotApprove", (fuses & Fuses.nameWrapper.cannotApprove) !== 0, true)

      return owner
    })
  })
]
