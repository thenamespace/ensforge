import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import type * as Promises from "@ensforge/sdk"
import { Name, Resolver, Role, Subname, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, decodeFunctionData, encodeFunctionData, getAddress, numberToHex, zeroAddress } from "viem"

import { signerOn } from "../writes/writes.test-utils.ts"

const codesOf = (plan: { readonly warnings: ReadonlyArray<{ readonly code: string }> }) =>
  plan.warnings.map((warning) => warning.code)

// The error a simulation of raw `calls` from the layer's signer decodes from the revert.
const revertOf = (calls: ReadonlyArray<{ readonly to: Address; readonly data: `0x${string}` }>) =>
  Effect.map(Write.simulate(Write.fromCalls({ calls })), (simulation) => simulation.steps[0]?.error)

const eac = (functionName: "grantRoles" | "revokeRoles", args: readonly [bigint, bigint, Address]) =>
  encodeFunctionData({ abi: Abis.v2.permissionedRegistry, functionName, args })

DevnetTest.layer(Mainnet, { isolate: true })("Role on the Mainnet devnet", (it) => {
  it.effect(
    "reads a role holder's roles, granted and revoked on a name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.roles")
        const read = (account: Address) => Role.get({ account, target: "registry", name }).pipe(Effect.provide(layer))

        const carol = yield* read(Accounts.carol.address)
        const alice = yield* read(Accounts.alice.address)
        const plan = yield* Write.prepare(
          Role.grant({ target: "registry", name, grantee: Accounts.bob.address, roles: ["setResolver"] })
        ).pipe(Effect.provide(layer))
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const granted = yield* read(Accounts.bob.address)
        yield* Write.send(
          Role.revoke({ target: "registry", name, holder: Accounts.bob.address, roles: ["setResolver"] })
        ).pipe(Effect.provide(layer))
        const revoked = yield* read(Accounts.bob.address)

        assert.deepStrictEqual(carol.names, ["setResolver"])
        assert.deepStrictEqual(carol.admin, [])
        assert.strictEqual(carol.contract, getAddress(l1.ensV2.ethRegistry.address))
        assert.includeMembers([...alice.admin], ["setResolverAdmin", "canTransferAdmin"])
        assert.deepStrictEqual(codesOf(plan), ["TOKEN_ID_REGENERATED"])
        assert.deepStrictEqual(granted.names, ["setResolver"])
        assert.strictEqual(revoked.roles, 0n)
      }),
    { meta: { cases: ["M:D7"] } }
  )

  it.effect(
    "grants root roles with grantRootRoles, regenerating no token",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { facts } = yield* l1.fixtures.byId("v2.subnames")
        const registry = getAddress(String(facts["parentRegistry"]))
        const sub = "sub.v2-parent.eth"
        const before = yield* Name.get({ name: sub }).pipe(Effect.provide(layer))

        const plan = yield* Write.prepare(
          Role.grant({
            target: "registry",
            contract: registry,
            root: true,
            grantee: Accounts.carol.address,
            roles: ["setSubregistry"]
          })
        ).pipe(Effect.provide(layer))
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const held = yield* Role.get({
          account: Accounts.carol.address,
          target: "registry",
          contract: registry,
          root: true
        })
          .pipe(Effect.provide(layer))
        const after = yield* Name.get({ name: sub }).pipe(Effect.provide(layer))

        // `grantRoles` on the root resource reverts `EACRootResourceNotAllowed`.
        assert.strictEqual(
          decodeFunctionData({ abi: Abis.v2.permissionedRegistry, data: plan.calls[0]?.data ?? "0x" }).functionName,
          "grantRootRoles"
        )
        assert.deepStrictEqual(codesOf(plan), [])
        assert.strictEqual(held.rootRoles, Roles.registry.setSubregistry)
        assert.strictEqual(held.resource, 0n)
        assert.strictEqual(after.tokenId, before.tokenId)
      }),
    { meta: { cases: ["W26", "W32"] } }
  )

  it.effect(
    "refuses role names and contracts of the other kind, and the zero address, before sending (H1)",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")
        const registry = l1.ensV2.ethRegistry.address
        const { value } = yield* Write.send(Resolver.deploy()).pipe(Effect.provide(layer))
        const refusal = (write: Promises.Write.Write<void, Promises.Role.grant.ErrorType>) =>
          Effect.flip(Write.prepare(write)).pipe(Effect.provide(layer))

        const resolverRoot = yield* Write.prepare(
          Role.grant({
            target: "resolver",
            contract: value.resolver,
            root: true,
            grantee: Accounts.carol.address,
            roles: ["setText"]
          })
        ).pipe(Effect.provide(layer))
        // `setAddr` is bit 0, the registry's `registrar` role.
        const wrongName = yield* refusal(
          Role.grant({ target: "registry", name, grantee: Accounts.carol.address, roles: ["setAddr"] as never })
        )
        const wrongKind = yield* refusal(
          Role.grant({
            target: "resolver",
            contract: registry,
            root: true,
            grantee: Accounts.carol.address,
            roles: ["setText"]
          })
        )
        const perRecord = yield* refusal(
          Role.grant({ target: "resolver", name, grantee: Accounts.carol.address, roles: ["setText"] })
        )
        const nobody = yield* refusal(
          Role.grant({ target: "registry", name, grantee: zeroAddress, roles: ["setResolver"] })
        )
        const reverted = yield* revertOf([{
          to: registry,
          data: eac("grantRoles", [Name.toTokenIdUnsafe(name), Roles.registry.setResolver, zeroAddress])
        }]).pipe(Effect.provide(layer))

        assert.strictEqual(resolverRoot.calls[0]?.to, getAddress(value.resolver))
        assert.strictEqual(wrongName.reason._tag, "InvalidRoles")
        assert.strictEqual(wrongKind.reason._tag, "InvalidAddress")
        assert.include(wrongKind.reason.detail, `target: "registry"`)
        assert.strictEqual(perRecord.reason._tag, "InvalidArgument")
        assert.strictEqual(nobody.reason._tag, "InvalidAddress")
        assert.strictEqual(reverted?.reason._tag, "InvalidAddress")
      }),
    { meta: { cases: ["W33"] } }
  )

  it.effect("refuses grants and revokes without the admin roles, and decodes the EAC reverts", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.bob)
      const { name } = yield* l1.fixtures.byId("v2.roles")
      const registry = l1.ensV2.ethRegistry.address
      const id = Name.toTokenIdUnsafe(name)

      const grant = yield* Effect.flip(
        Write.prepare(Role.grant({ target: "registry", name, grantee: Accounts.bob.address, roles: ["setResolver"] }))
      ).pipe(Effect.provide(layer))
      const revoke = yield* Effect.flip(
        Write.prepare(
          Role.revoke({ target: "registry", name, holder: Accounts.carol.address, roles: ["setResolver"] })
        )
      ).pipe(Effect.provide(layer))
      const reverts = yield* Effect.all([
        revertOf([{ to: registry, data: eac("grantRoles", [id, Roles.registry.setResolver, Accounts.bob.address]) }]),
        revertOf([{
          to: registry,
          data: eac("revokeRoles", [id, Roles.registry.setResolver, Accounts.carol.address])
        }]),
        revertOf([{
          to: registry,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "setResolver",
            args: [id, Accounts.bob.address]
          })
        }])
      ]).pipe(Effect.provide(layer))

      assert.strictEqual(grant.reason._tag, "CannotGrantRoles")
      assert.strictEqual(revoke.reason._tag, "CannotGrantRoles")
      assert.deepStrictEqual(Arr.map(reverts, (error) => error?.reason._tag), [
        "CannotGrantRoles",
        "CannotGrantRoles",
        "MissingRoles"
      ])
    }))

  it.effect(
    "refuses a 16th holder of a role before sending, decodes EACMaxAssignees, and still transfers the name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.roles")
        const registry = l1.ensV2.ethRegistry.address
        const id = Name.toTokenIdUnsafe(name)
        const holder = (index: number) => getAddress(numberToHex(index, { size: 20 }))

        // Alice and carol hold setResolver; thirteen more fill its count of fifteen.
        yield* Effect.forEach(Arr.range(1, 13), (index) =>
          l1.send({
            account: Accounts.alice,
            to: registry,
            data: eac("grantRoles", [id, Roles.registry.setResolver, holder(index)])
          }), { discard: true })
        const refused = yield* Effect.flip(
          Write.prepare(Role.grant({ target: "registry", name, grantee: holder(14), roles: ["setResolver"] }))
        ).pipe(Effect.provide(layer))
        const reverted = yield* revertOf([{
          to: registry,
          data: eac("grantRoles", [id, Roles.registry.setResolver, holder(14)])
        }]).pipe(Effect.provide(layer))
        yield* Write.send(Name.transfer({ name, to: Accounts.bob.address })).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(refused.reason._tag, "InvalidRoles")
        assert.deepStrictEqual(refused.reason._tag === "InvalidRoles" ? refused.reason.input : undefined, [
          "setResolver"
        ])
        assert.strictEqual(reverted?.reason._tag, "InvalidRoles")
        assert.strictEqual(state.owner, Accounts.bob.address)
      }),
    { meta: { cases: ["W27"] } }
  )

  it.effect(
    "refuses to revoke canTransferAdmin from the holder, and under the flag freezes transfers",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")
        const options = {
          target: "registry",
          name,
          holder: Accounts.alice.address,
          roles: ["canTransferAdmin"]
        } as const

        const refused = yield* Effect.flip(Write.prepare(Role.revoke(options))).pipe(Effect.provide(layer))
        const plan = yield* Write.prepare(Role.revoke({ ...options, allowIrreversible: true })).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const transfer = yield* Effect.flip(Write.prepare(Name.transfer({ name, to: Accounts.bob.address }))).pipe(
          Effect.provide(layer)
        )

        assert.strictEqual(refused.reason._tag, "InvalidRoles")
        assert.include(codesOf(plan), "ROLE_ADMIN_LOCKOUT")
        assert.strictEqual(transfer.reason._tag, "TransferDisallowed")
      }),
    { meta: { cases: ["W30"] } }
  )

  it.effect(
    "warns when the last holder of an admin role revokes it, and not while another holds it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.roles")
        const revoke = (holder: Address) =>
          Write.prepare(Role.revoke({ target: "registry", name, holder, roles: ["setResolverAdmin"] })).pipe(
            Effect.provide(layer)
          )

        const last = yield* revoke(Accounts.alice.address)
        yield* Write.send(
          Role.grant({ target: "registry", name, grantee: Accounts.carol.address, roles: ["setResolver"] })
        ).pipe(Effect.provide(layer))
        const regular = yield* Write.prepare(
          Role.revoke({ target: "registry", name, holder: Accounts.carol.address, roles: ["setResolver"] })
        ).pipe(Effect.provide(layer))

        // setResolverAdmin is in the regeneration set too.
        assert.deepStrictEqual(codesOf(last), ["TOKEN_ID_REGENERATED", "ROLE_ADMIN_LOCKOUT"])
        assert.include(last.warnings[1]?.message, "setResolverAdmin")
        assert.notInclude(codesOf(regular), "ROLE_ADMIN_LOCKOUT")
      }),
    { meta: { cases: ["M:A24"] } }
  )

  it.effect(
    "reads no roles on an expired name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.expired")

        const held = yield* Role.get({ account: Accounts.alice.address, target: "registry", name }).pipe(
          Effect.provide(layer)
        )
        const refused = yield* Effect.flip(
          Write.prepare(
            Role.grant({ target: "registry", name, grantee: Accounts.bob.address, roles: ["setResolver"] })
          )
        ).pipe(Effect.provide(layer))

        assert.strictEqual(held.roles & ~held.rootRoles, 0n)
        assert.deepStrictEqual(held.names, [])
        assert.strictEqual(refused.reason._tag, "NameExpired")
      }),
    { meta: { cases: ["W35"] } }
  )

  it.effect(
    "grants roles through the labelhash, which any version of a regenerated token id names",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name, facts } = yield* l1.fixtures.byId("v2.regenerated")

        const plan = yield* Write.prepare(
          Role.grant({ target: "registry", name, grantee: Accounts.carol.address, roles: ["setResolver"] })
        ).pipe(Effect.provide(layer))
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const held = yield* Role.get({ account: Accounts.carol.address, target: "registry", name }).pipe(
          Effect.provide(layer)
        )
        const explicit = yield* Role.get({
          account: Accounts.carol.address,
          target: "registry",
          name,
          contract: l1.ensV2.ethRegistry.address
        }).pipe(Effect.provide(layer))
        const { args } = decodeFunctionData({ abi: Abis.v2.permissionedRegistry, data: plan.calls[0]?.data ?? "0x" })

        assert.strictEqual(args?.[0], Name.toTokenIdUnsafe(name))
        assert.notStrictEqual(args?.[0], BigInt(String(facts["tokenId"])))
        assert.includeMembers([...held.names], ["setResolver", "setSubregistry"])
        assert.deepStrictEqual(explicit, held)
      }),
    { meta: { cases: ["W36"] } }
  )

  it.effect(
    "grants renew on a name only where the registry checks it there (D10.3)",
    () =>
      Effect.gen(function*() {
        const alice = yield* signerOn(Accounts.alice)
        const carol = yield* signerOn(Accounts.carol)
        const old = yield* alice.l1.fixtures.byId("v2.roles.previous-registry-child")
        const { name: current } = yield* alice.l1.fixtures.byId("v2.subnames")
        const { name: dotEth } = yield* alice.l1.fixtures.byId("v2.registered")
        const renew = (name: string) =>
          Role.grant({ target: "registry", name, grantee: Accounts.carol.address, roles: ["renew"] })

        const refusals = yield* Effect.all(
          [current, dotEth].map((name) => Effect.flip(Write.prepare(renew(name))).pipe(Effect.provide(alice.layer)))
        )
        yield* Write.send(renew(old.name)).pipe(Effect.provide(alice.layer))
        const { expiry } = yield* Name.get({ name: old.name }).pipe(Effect.provide(alice.layer))
        const later = (expiry ?? 0n) + 86_400n
        yield* Write.send(Subname.update({ name: old.name, expiry: later })).pipe(Effect.provide(carol.layer))
        const renewed = yield* Name.get({ name: old.name }).pipe(Effect.provide(alice.layer))

        assert.deepStrictEqual(Arr.map(refusals, (error) => error.reason._tag), ["InvalidRoles", "InvalidRoles"])
        assert.include(refusals[0]?.reason.detail, "root: true")
        assert.strictEqual(renewed.expiry, later)
      }),
    { meta: { cases: ["W39"] } }
  )

  it.effect(
    "refuses admin roles at a WrapperRegistry's root before signing, as the registry does",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { facts } = yield* l1.fixtures.byId("migration.locked")
        const registry = getAddress(String(facts["wrapperRegistry"]))
        const grant = (roles: ReadonlyArray<"renew" | "renewAdmin">) =>
          Role.grant({ target: "registry", contract: registry, root: true, grantee: Accounts.carol.address, roles })

        // The parent's owner holds the WrapperRegistry's root roles, admin roles among them, as its virtual owner.
        const held = yield* Role.get({
          account: Accounts.alice.address,
          target: "registry",
          contract: registry,
          root: true
        })
          .pipe(Effect.provide(layer))
        const refused = yield* Effect.flip(Write.prepare(grant(["renewAdmin"]))).pipe(Effect.provide(layer))
        const reverted = yield* revertOf([{
          to: registry,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "grantRootRoles",
            args: [Roles.registry.renewAdmin, Accounts.carol.address]
          })
        }]).pipe(Effect.provide(layer))
        yield* Write.send(grant(["renew"])).pipe(Effect.provide(layer))
        const granted = yield* Role.get({
          account: Accounts.carol.address,
          target: "registry",
          contract: registry,
          root: true
        }).pipe(Effect.provide(layer))

        assert.include([...held.admin], "renewAdmin")
        assert.strictEqual(refused.reason._tag, "CannotGrantRoles")
        assert.include(refused.reason.detail, "WrapperRegistry")
        assert.strictEqual(reverted?.reason._tag, "CannotGrantRoles")
        assert.strictEqual(granted.rootRoles, Roles.registry.renew)
      })
  )

  it.effect("revokes a WrapperRegistry's root roles from the name's owner, and refuses to from an operator", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const { facts } = yield* l1.fixtures.byId("migration.locked")
      const scope = { target: "registry", contract: getAddress(String(facts["wrapperRegistry"])), root: true } as const
      const roles = ["registrar"] as const
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV2.ethRegistry.address,
        data: encodeFunctionData({
          abi: Abis.v2.permissionedRegistry,
          functionName: "setApprovalForAll",
          args: [Accounts.operator.address, true]
        })
      })

      const before = yield* Role.get({ ...scope, account: Accounts.alice.address }).pipe(Effect.provide(layer))
      const operator = yield* Effect.flip(
        Write.prepare(Role.revoke({ ...scope, holder: Accounts.operator.address, roles }))
      ).pipe(Effect.provide(layer))
      yield* Write.send(Role.revoke({ ...scope, holder: Accounts.alice.address, roles })).pipe(Effect.provide(layer))
      const after = yield* Role.get({ ...scope, account: Accounts.alice.address }).pipe(Effect.provide(layer))

      assert.include([...before.names], "registrar")
      assert.strictEqual(operator.reason._tag, "InvalidRoles")
      assert.strictEqual(after.rootRoles, before.rootRoles & ~Roles.registry.registrar)
    }))

  it.effect("grants and reads a PermissionedResolver's root roles, typed by the resolver's table", () =>
    Effect.gen(function*() {
      const { layer } = yield* signerOn(Accounts.alice)
      const { value } = yield* Write.send(Resolver.deploy()).pipe(Effect.provide(layer))
      const scope = { target: "resolver", contract: value.resolver, root: true } as const

      yield* Write.send(Role.grant({ ...scope, grantee: Accounts.carol.address, roles: ["setText", "setAddr"] }))
        .pipe(Effect.provide(layer))
      const held = yield* Role.get({ ...scope, account: Accounts.carol.address }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(held.names, ["setAddr", "setText"])
      assert.strictEqual(held.rootRoles, Roles.resolver.setAddr | Roles.resolver.setText)
    }))
})
