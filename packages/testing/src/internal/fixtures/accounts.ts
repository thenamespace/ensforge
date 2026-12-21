import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Effect from "effect/Effect"
import { concatHex, namehash } from "viem"
import { mnemonicToAccount } from "viem/accounts"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import type { Fixture } from "./Fixture.ts"

/**
 * Accounts acting on names other than as owners: operators, delegates, an HCA and an EIP-7702 EOA.
 */
export const accounts: ReadonlyArray<Fixture> = [
  {
    id: "account.v1-operator",
    cases: ["M:D4", "A01"],
    tags: { kind: "account", account: "v1-operator" },
    // The operator may act for alice on the registry and the registrar.
    prelaunch: Effect.fnUntraced(function*(c) {
      const account = { account: Accounts.alice }

      yield* c.call(c.v1.registry, "setApprovalForAll", [Accounts.operator.address, true], account)
      yield* c.call(c.v1.baseRegistrar, "setApprovalForAll", [Accounts.operator.address, true], account)

      return { name: "v1-plain.eth", owner: Accounts.alice.address, operator: Accounts.operator.address }
    }),
    check: Effect.fnUntraced(function*(c) {
      const approved = yield* c.read(c.v1.registry, "isApprovedForAll", [
        Accounts.alice.address,
        Accounts.operator.address
      ])

      yield* c.expect("registry operator", approved, true)
    })
  },
  {
    id: "account.resolver-delegate",
    cases: ["M:D6", "A02"],
    tags: { kind: "account", account: "resolver-delegate" },
    // A per-name delegate on the PublicResolver, granted by the current owner.
    prelaunch: Effect.fnUntraced(function*(c) {
      yield* c.call(c.v1.publicResolver, "approve", [namehash("v1-plain.eth"), Accounts.approved.address, true], {
        account: Accounts.alice
      })

      return { name: "v1-plain.eth", owner: Accounts.alice.address, delegate: Accounts.approved.address }
    }),
    check: Effect.fnUntraced(function*(c) {
      const delegated = yield* c.read(c.v1.publicResolver, "isApprovedFor", [
        Accounts.alice.address,
        namehash("v1-plain.eth"),
        Accounts.approved.address
      ])

      yield* c.expect("delegate", delegated, true)
    })
  },
  {
    id: "account.hca",
    cases: ["M:D9", "Z04"],
    tags: { kind: "account", account: "hca" },
    v2: true,
    // Alice's standalone HCA, deployed through the factory with the approved implementation.
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2
      const { standaloneFactory, standaloneImplementation } = v2.hca

      yield* c.call(standaloneFactory, "deploy", [
        Accounts.alice.address,
        standaloneImplementation.address,
        BigInt("0")
      ], {
        account: Accounts.alice
      })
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

      return { name: "v1-plain.eth", owner: Accounts.alice.address, hca }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const { hca } = yield* c.v2
      const owner = yield* c.read(hca.standaloneFactory, "hcaOwners", [factAddress(facts, "hca")])

      yield* c.expect("HCA owner", owner, Accounts.alice.address)
    })
  },
  {
    id: "account.eip7702",
    cases: ["A03"],
    tags: { kind: "account", account: "eip7702", cheat: "set-code" },
    // An EOA delegated (EIP-7702) to the ERC-1155 receiver mock, whose configuration lives in storage the EOA does
    // not have: whether it accepts tokens depends on the delegate.
    prelaunch: Effect.fnUntraced(function*(c) {
      const delegate = c.mocks.wallets.erc1155Receiver.address
      // Past the named accounts and the gateway signer, so no account the devnet uses changes behaviour.
      const eoa = mnemonicToAccount("test test test test test test test test test test test junk", {
        addressIndex: 11
      }).address

      yield* c.cheat((client) => client.setCode({ address: eoa, bytecode: concatHex(["0xef0100", delegate]) }))

      return { name: "v1-plain.eth", account: eoa, delegate }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const code = yield* c.cheat((client) => client.getCode({ address: factAddress(facts, "account") }))

      yield* c.expect("delegated", code?.startsWith("0xef0100") ?? false, true)
    })
  }
]
