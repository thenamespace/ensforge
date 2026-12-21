import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Hca, HcaGovernance, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { getAddress, parseEventLogs } from "viem"

import standaloneImplementation from "@ensforge/testing/artifacts/hca/StandaloneHCAImplementation.json" with {
  type: "json"
}
import { signerOn } from "../writes/writes.test-utils.ts"

DevnetTest.layer(Mainnet, { isolate: true })("Hca accounts on the Mainnet devnet", (it) => {
  it.effect(
    "predicts, deploys, reads and verifies the signer's HCA at the address the factory deploys",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.carol)
        const { hca } = l1.ensV2

        const predicted = yield* Hca.predictAddress().pipe(Effect.provide(layer))
        const before = yield* Hca.get().pipe(Effect.provide(layer))
        const deployed = yield* Write.send(Hca.deploy()).pipe(Effect.provide(layer))
        const [event] = parseEventLogs({
          abi: Abis.v2.standaloneHcaFactory,
          eventName: "HCADeployed",
          logs: deployed.receipts.flatMap((receipt) => receipt.logs)
        })
        const verified = yield* Hca.verify().pipe(Effect.provide(layer))
        const byAddress = yield* Hca.get({ address: predicted }).pipe(Effect.provide(layer))

        assert.deepInclude(before, { address: predicted, deployed: false, implementation: null, problems: [] })
        assert.strictEqual(deployed.value.address, predicted)
        assert.strictEqual(event?.args.hca, predicted)
        assert.instanceOf(verified, Hca.Account)
        assert.deepInclude(verified, {
          address: predicted,
          owner: Accounts.carol.address,
          deployed: true,
          authorizedOwner: Accounts.carol.address,
          implementation: getAddress(hca.standaloneImplementation.address),
          sessionNonce: 0n,
          problems: []
        })
        assert.deepStrictEqual(byAddress.problems, [])
      }),
    { meta: { cases: ["M:D9"] } }
  )

  it.effect("finds the problems of an address that is not the owner's HCA, from the factory, not the account (L43)", () =>
    Effect.gen(function*() {
      // The `account.hca` fixture deployed alice's HCA.
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const alices = yield* Hca.predictAddress().pipe(Effect.provide(layer))

      const asBobs = yield* Hca.get({ address: alices, owner: Accounts.bob.address }).pipe(Effect.provide(layer))
      const resolver = yield* Hca.get({ address: l1.ensV2.publicResolver.address }).pipe(Effect.provide(layer))
      const refused = yield* Effect.flip(
        Hca.verify({ address: l1.ensV2.publicResolver.address }).pipe(Effect.provide(layer))
      )

      assert.sameMembers([...asBobs.problems], ["address-mismatch", "owner-mismatch"])
      assert.isNull(resolver.implementation)
      assert.sameMembers([...resolver.problems], [
        "owner-unavailable",
        "unknown-account",
        "untrusted-implementation",
        "not-certified"
      ])
      assert.strictEqual(refused._tag, "HcaError")
      assert.deepInclude(refused.reason, { _tag: "HcaNotVerified", problems: resolver.problems })
    }))

  it.effect(
    "keeps deployed HCAs verified when governance withdraws their implementation, and refuses new deployments",
    () =>
      Effect.gen(function*() {
        const alice = yield* signerOn(Accounts.alice)
        const bob = yield* signerOn(Accounts.bob)
        const governance = yield* signerOn(Accounts.owner)
        const implementation = alice.l1.ensV2.hca.standaloneImplementation.address

        yield* Write.send(HcaGovernance.setDeploymentApproval({ implementation, approved: false })).pipe(
          Effect.provide(governance.layer)
        )
        const kept = yield* Hca.verify().pipe(Effect.provide(alice.layer))
        const refused = yield* Effect.flip(Write.send(Hca.deploy()).pipe(Effect.provide(bob.layer)))

        assert.deepStrictEqual(kept.problems, [])
        assert.strictEqual(refused._tag, "HcaError")
        assert.strictEqual(refused.reason._tag, "HcaUnavailable")
      }),
    { meta: { cases: ["Z04"] } }
  )

  it.effect("upgrades only to an implementation the upgrade set approves and that accepts the current one", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const governance = yield* signerOn(Accounts.owner)
      const { hca } = l1.ensV2
      const current = getAddress(hca.standaloneImplementation.address)
      const next = yield* l1.deploy({
        label: "test.nextHcaImplementation",
        artifact: {
          abi: Abis.v2.standaloneSingleOwnerHca,
          bytecode: standaloneImplementation.bytecode as `0x${string}`
        },
        args: [
          hca.entryPoint,
          hca.ownerAndSessionValidator.address,
          hca.intentExecutor.address,
          "0x",
          hca.upgradeSet.address,
          hca.upgradeSet.address,
          hca.standaloneFactory.address
        ]
      })
      yield* Write.send(Hca.deploy()).pipe(Effect.provide(layer))

      const same = yield* Effect.flip(Write.prepare(Hca.upgrade({ implementation: current }))).pipe(
        Effect.provide(layer)
      )
      const unapproved = yield* Effect.flip(Write.prepare(Hca.upgrade({ implementation: next.address }))).pipe(
        Effect.provide(layer)
      )
      // An address with no code is no HCA implementation: not approved, rather than a failed read.
      const codeless = yield* Hca.getUpgrade({ implementation: Accounts.carol.address }).pipe(Effect.provide(layer))
      // The new implementation accepts upgrades from what the upgrade set holds: the current one and itself.
      yield* Effect.forEach(
        [current, next.address],
        (implementation) =>
          Write.send(HcaGovernance.setUpgradeApproval({ implementation, approved: true })).pipe(
            Effect.provide(governance.layer)
          )
      )
      const allowed = yield* Hca.getUpgrade({ implementation: next.address }).pipe(Effect.provide(layer))
      yield* Write.send(Hca.upgrade({ implementation: next.address })).pipe(Effect.provide(layer))
      const upgraded = yield* Hca.verify().pipe(Effect.provide(layer))

      assert.deepInclude(same.reason, { _tag: "HcaUpgradeNotAllowed", reason: "same" })
      assert.deepInclude(unapproved.reason, { _tag: "HcaUpgradeNotAllowed", reason: "not-approved" })
      assert.deepStrictEqual(codeless, { allowed: false, current, reason: "not-approved" })
      assert.deepStrictEqual(allowed, { allowed: true, current, reason: "approved" })
      assert.strictEqual(upgraded.implementation, getAddress(next.address))
      assert.strictEqual(upgraded.initialImplementation, current)
    }))
})
