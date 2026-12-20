import { assert } from "@effect/vitest"
import { Roles } from "@ensforge/contracts"
import { HcaGovernance, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { getAddress, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

// Any address works as an implementation the governance approves: the contracts store it without calling it.
const candidate = getAddress("0x00000000000000000000000000000000000000c0")

DevnetTest.layer(Mainnet)("HcaGovernance on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("approves implementations for deployments and upgrades, and refuses an account without authority", () =>
      Effect.gen(function*() {
        const governance = yield* signerOn(accounts.owner)
        const bob = yield* signerOn(accounts.bob)
        const { hca } = governance.l1.ensV2

        const before = yield* HcaGovernance.get({ implementation: candidate }).pipe(Effect.provide(governance.layer))
        yield* Write.send(HcaGovernance.setDeploymentApproval({ implementation: candidate, approved: true })).pipe(
          Effect.provide(governance.layer)
        )
        yield* Write.send(HcaGovernance.setUpgradeApproval({ implementation: candidate, approved: true })).pipe(
          Effect.provide(governance.layer)
        )
        const after = yield* HcaGovernance.get({ implementation: candidate }).pipe(Effect.provide(governance.layer))
        const unchanged = yield* Effect.flip(
          Write.prepare(HcaGovernance.setUpgradeApproval({ implementation: candidate, approved: true }))
        ).pipe(Effect.provide(governance.layer))
        const notOwner = yield* Effect.flip(
          Write.prepare(HcaGovernance.setDeploymentApproval({ implementation: candidate, approved: false }))
        ).pipe(Effect.provide(bob.layer))
        const missingRoles = yield* Effect.flip(
          Write.prepare(HcaGovernance.setUpgradeApproval({ implementation: candidate, approved: false }))
        ).pipe(Effect.provide(bob.layer))

        assert.deepStrictEqual(before, {
          owner: accounts.owner.address,
          upgradeSet: hca.upgradeSet.address,
          deploymentApproved: false,
          upgradeApproved: false
        })
        assert.deepInclude(after, { deploymentApproved: true, upgradeApproved: true })
        assert.deepInclude(unchanged.reason, { _tag: "InvalidArgument", argument: "approved" })
        assert.strictEqual(notOwner._tag, "AuthorizationError")
        assert.deepInclude(notOwner.reason, { _tag: "NotOwner", owner: accounts.owner.address })
        assert.strictEqual(missingRoles._tag, "AuthorizationError")
        assert.deepInclude(missingRoles.reason, { _tag: "MissingRoles", roles: Roles.addressSet.approve })
      }))

    it.effect("grants and revokes upgrade set roles, and refuses an account without their admin roles", () =>
      Effect.gen(function*() {
        const governance = yield* signerOn(accounts.owner)
        const bob = yield* signerOn(accounts.bob)

        const ungranted = yield* Effect.flip(
          Write.prepare(HcaGovernance.grantRoles({ grantee: accounts.carol.address, roles: ["approve"] }))
        ).pipe(Effect.provide(bob.layer))
        yield* Write.send(HcaGovernance.grantRoles({ grantee: accounts.bob.address, roles: ["approve"] })).pipe(
          Effect.provide(governance.layer)
        )
        yield* Write.send(HcaGovernance.setUpgradeApproval({ implementation: candidate, approved: true })).pipe(
          Effect.provide(bob.layer)
        )
        const unrevoked = yield* Effect.flip(
          Write.prepare(HcaGovernance.revokeRoles({ holder: accounts.owner.address, roles: ["approve"] }))
        ).pipe(Effect.provide(bob.layer))
        yield* Write.send(HcaGovernance.revokeRoles({ holder: accounts.bob.address, roles: Roles.addressSet.approve }))
          .pipe(Effect.provide(governance.layer))
        const revoked = yield* Effect.flip(
          Write.prepare(HcaGovernance.setUpgradeApproval({ implementation: candidate, approved: false }))
        ).pipe(Effect.provide(bob.layer))
        const unknown = yield* Effect.flip(
          Write.prepare(HcaGovernance.grantRoles({ grantee: accounts.bob.address, roles: Roles.registry.renew }))
        ).pipe(Effect.provide(governance.layer))
        const upgradeApproved = yield* HcaGovernance.get({ implementation: candidate }).pipe(
          Effect.map((value) => value.upgradeApproved),
          Effect.provide(governance.layer)
        )

        assert.deepInclude(ungranted.reason, { _tag: "CannotGrantRoles", roleNames: ["approve"] })
        assert.isTrue(upgradeApproved)
        assert.deepInclude(unrevoked.reason, { _tag: "CannotGrantRoles", roleNames: ["approve"] })
        assert.deepInclude(revoked.reason, { _tag: "MissingRoles" })
        assert.deepInclude(unknown.reason, { _tag: "InvalidRoles" })
      }))

    it.effect("transfers and renounces the factory, each only from its owner", () =>
      Effect.gen(function*() {
        const governance = yield* signerOn(accounts.owner)
        const bob = yield* signerOn(accounts.bob)

        const refused = yield* Effect.flip(Write.prepare(HcaGovernance.transfer({ newOwner: accounts.bob.address })))
          .pipe(Effect.provide(bob.layer))
        const zero = yield* Effect.flip(Write.prepare(HcaGovernance.transfer({ newOwner: zeroAddress }))).pipe(
          Effect.provide(governance.layer)
        )
        yield* Write.send(HcaGovernance.transfer({ newOwner: accounts.bob.address })).pipe(
          Effect.provide(governance.layer)
        )
        const transferred = yield* HcaGovernance.get().pipe(Effect.provide(bob.layer))
        const formerOwner = yield* Effect.flip(Write.prepare(HcaGovernance.renounce())).pipe(
          Effect.provide(governance.layer)
        )
        yield* Write.send(HcaGovernance.renounce()).pipe(Effect.provide(bob.layer))
        const renounced = yield* HcaGovernance.get().pipe(Effect.provide(bob.layer))

        assert.deepInclude(refused.reason, { _tag: "NotOwner" })
        assert.deepInclude(zero.reason, { _tag: "InvalidAddress" })
        assert.strictEqual(transferred.owner, accounts.bob.address)
        assert.deepInclude(formerOwner.reason, { _tag: "NotOwner", owner: accounts.bob.address })
        assert.strictEqual(renounced.owner, zeroAddress)
      }))
  })
})
