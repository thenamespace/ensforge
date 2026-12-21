import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { namehash } from "viem"

import { factAddress } from "../../Fixtures.ts"
import { offchainAddress } from "../modules/ensGateways/l2Answers.ts"
import type { Fixture } from "./Fixture.ts"

/**
 * Names only a CCIP-Read gateway answers for: a primary name whose forward name is a Namespace off-chain subname
 * (`ns-offchain.eth`, fixture `namespaces.parent.namespace.offchain`), whose gateway gives every name the address
 * `offchainAddress`.
 */
export const offchainNames: ReadonlyArray<Fixture> = [
  {
    id: "primary.offchain-forward",
    cases: ["P12"],
    tags: { kind: "primary", reverse: "addr.reverse", forward: "offchain" },
    namespaces: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const name = "alice.ns-offchain.eth"

      yield* c.cheat((client) => client.impersonateAccount({ address: offchainAddress }))
      yield* c.cheat((client) => client.setBalance({ address: offchainAddress, value: BigInt("10") ** BigInt("18") }))
      yield* c.call(c.v1.reverseRegistrar, "setName", [name], { account: offchainAddress })
      yield* c.cheat((client) => client.stopImpersonatingAccount({ address: offchainAddress }))

      return { name, address: offchainAddress, reverseName: name }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const node = namehash(`${factAddress(facts, "address").slice(2).toLowerCase()}.addr.reverse`)
      const resolver = yield* c.read(c.v1.registry, "resolver", [node])
      const name = yield* c.read({ address: resolver, abi: Abis.v1.publicResolver }, "name", [node])

      yield* c.expect("addr.reverse name", name, facts["reverseName"])
    })
  }
]
