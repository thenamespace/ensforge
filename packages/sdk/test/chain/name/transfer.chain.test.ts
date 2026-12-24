import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import { Name, Records, Resolver, Role, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, toFunctionSelector } from "viem"

import { signerOn } from "../writes/writes.test-utils.ts"

const codesOf = (plan: { readonly warnings: ReadonlyArray<{ readonly code: string }> }) =>
  plan.warnings.map((warning) => warning.code)

const selectorOf = (
  plan: { readonly steps: ReadonlyArray<{ readonly calls: ReadonlyArray<{ readonly data: string }> }> }
) => plan.steps.flatMap((step) => step.calls).map((call) => call.data.slice(0, 10))

// The error a simulation of `write` decodes from its revert.
const revertOf = (write: Parameters<typeof Write.simulate>[0]) =>
  Effect.map(Write.simulate(write), (simulation) => simulation.steps[0]?.error)

const safeTransfer = toFunctionSelector("safeTransferFrom(address,address,uint256,uint256,bytes)")
const unsafeTransfer = toFunctionSelector("unsafeTransfer(address,uint256,bytes)")

DevnetTest.layer(Mainnet, { isolate: true })("Name.transfer on ENSv2 on the Mainnet devnet", (it) => {
  it.effect(
    "sends a safe transfer of a .eth name its holder alone holds roles on",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")

        const plan = yield* Write.prepare(Name.transfer({ name, to: Accounts.bob.address })).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(codesOf(plan), [])
        assert.deepStrictEqual(selectorOf(plan), [safeTransfer])
        assert.strictEqual(state.owner, Accounts.bob.address)
      }),
    { meta: { cases: ["M:A14"] } }
  )

  it.effect(
    "transfers a subname of a registry that is not emancipated unsafely, and refuses with unsafe false",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.bob)
        const { name } = yield* l1.fixtures.byId("v2.subnames")
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

        const refused = yield* Effect.flip(
          Write.prepare(Name.transfer({ name, to: Accounts.carol.address, unsafe: false }))
        ).pipe(Effect.provide(layer))
        // The registry's own refusal, decoded: a safe transfer sent anyway.
        const reverted = yield* revertOf(Write.fromCalls({
          calls: [{
            to: state.registry as Address,
            data: encodeFunctionData({
              abi: Abis.v2.permissionedRegistry,
              functionName: "safeTransferFrom",
              args: [Accounts.bob.address, Accounts.carol.address, state.tokenId ?? 0n, 1n, "0x"]
            })
          }]
        })).pipe(Effect.provide(layer))
        const plan = yield* Write.prepare(Name.transfer({ name, to: Accounts.carol.address })).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const moved = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.deepInclude(refused.reason, { _tag: "RegistryNotEmancipated" })
        assert.strictEqual(reverted?.reason._tag, "RegistryNotEmancipated")
        assert.deepStrictEqual(codesOf(plan), ["TRANSFER_UNSAFE"])
        assert.deepStrictEqual(selectorOf(plan), [unsafeTransfer])
        assert.strictEqual(moved.owner, Accounts.carol.address)
      }),
    { meta: { cases: ["W29"] } }
  )

  it.effect(
    "transfers a regenerated token unsafely, since the registry's single-assignee check never passes for it",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.regenerated")

        const refused = yield* Effect.flip(
          Write.prepare(Name.transfer({ name, to: Accounts.bob.address, unsafe: false }))
        ).pipe(Effect.provide(layer))
        const plan = yield* Write.prepare(Name.transfer({ name, to: Accounts.bob.address })).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.strictEqual(refused.reason._tag, "TransferDisallowed")
        assert.includeMembers(codesOf(plan), ["TRANSFER_UNSAFE"])
        assert.deepStrictEqual(selectorOf(plan), [unsafeTransfer])
        assert.strictEqual(state.owner, Accounts.bob.address)
      }),
    { meta: { cases: ["W24", "M:A25"] } }
  )

  it.effect("warns about roles others keep, needs an indexer to revoke them, and decodes the registry's refusal", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("v2.roles")
      const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

      const plan = yield* Write.prepare(Name.transfer({ name, to: Accounts.bob.address })).pipe(Effect.provide(layer))
      const revoke = yield* Effect.flip(
        Write.prepare(Name.transfer({ name, to: Accounts.bob.address, delegates: "revoke" }))
      ).pipe(Effect.provide(layer))
      const reverted = yield* revertOf(Write.fromCalls({
        calls: [{
          to: state.registry as Address,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "safeTransferFrom",
            args: [Accounts.alice.address, Accounts.bob.address, state.tokenId ?? 0n, 1n, "0x"]
          })
        }]
      })).pipe(Effect.provide(layer))

      assert.includeMembers(codesOf(plan), ["ROLES_RETAINED", "TRANSFER_UNSAFE"])
      assert.deepInclude(revoke, { _tag: "ConfigError" })
      assert.strictEqual(revoke.reason._tag, "IndexerNotConfigured")
      assert.deepInclude(reverted?.reason, {
        _tag: "TransferDisallowed",
        detail: "other accounts hold roles on the name"
      })
    }))

  it.effect(
    "refuses a holder without canTransferAdmin before signing, and decodes the registry's TransferDisallowed",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")
        const before = yield* Name.get({ name }).pipe(Effect.provide(layer))
        yield* l1.send({
          account: Accounts.alice,
          to: before.registry as Address,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "revokeRoles",
            args: [before.tokenId ?? 0n, Roles.registry.canTransferAdmin, Accounts.alice.address]
          })
        })
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

        const refused = yield* Effect.flip(Write.prepare(Name.transfer({ name, to: Accounts.bob.address })))
          .pipe(Effect.provide(layer))
        const reverted = yield* revertOf(Write.fromCalls({
          calls: [{
            to: state.registry as Address,
            data: encodeFunctionData({
              abi: Abis.v2.permissionedRegistry,
              functionName: "unsafeTransfer",
              args: [Accounts.bob.address, state.tokenId ?? 0n, "0x"]
            })
          }]
        })).pipe(Effect.provide(layer))

        assert.deepStrictEqual([refused._tag, refused.reason._tag], ["AuthorizationError", "TransferDisallowed"])
        assert.deepStrictEqual([reverted?._tag, reverted?.reason._tag], ["AuthorizationError", "TransferDisallowed"])
      }),
    { meta: { cases: ["W30"] } }
  )

  it.effect(
    "refuses an expired name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.expired")

        const error = yield* Effect.flip(Write.prepare(Name.transfer({ name, to: Accounts.bob.address })))
          .pipe(Effect.provide(layer))

        assert.strictEqual(error.reason._tag, "NameExpired")
      }),
    { meta: { cases: ["W31"] } }
  )

  it.effect(
    "refuses to hand over a shared resolver, and the other name on it stays writable",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.bob)
        const { name } = yield* l1.fixtures.byId("records.v2")
        const linked = yield* l1.fixtures.byId("records.v2.linked")

        const refused = yield* Effect.flip(
          Write.prepare(Name.transfer({ name, to: Accounts.carol.address, records: "handover" }))
        ).pipe(Effect.provide(layer))
        const kept = yield* Write.prepare(Name.transfer({ name, to: Accounts.carol.address })).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(Records.set({ name: linked.name, texts: { url: "https://still.mine" } }))
          .pipe(Effect.provide(layer))
        const url = yield* Records.getText({ name: linked.name, key: "url" }).pipe(Effect.provide(layer))

        assert.deepInclude(refused.reason, { _tag: "InvalidArgument", argument: "records" })
        assert.deepStrictEqual(codesOf(kept), ["RECORD_CONTROL_RETAINED"])
        assert.strictEqual(url, "https://still.mine")
      }),
    { meta: { cases: ["M:B5"] } }
  )

  it.effect("hands over a resolver of the name alone and writes the recipient's ETH address first", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const { name } = yield* l1.fixtures.byId("v2.registered")
      const { value } = yield* Write.send(Resolver.deploy({ name })).pipe(Effect.provide(layer))
      const rolesOf = (account: Address) =>
        l1.use((client) =>
          client.readContract({
            address: value.resolver,
            abi: Abis.v2.permissionedResolver,
            functionName: "roles",
            args: [0n, account]
          })
        )

      const plan = yield* Write.prepare(
        Name.transfer({ name, to: Accounts.carol.address, records: "handover", setEthAddress: true })
      ).pipe(Effect.provide(layer))
      yield* Write.send(plan).pipe(Effect.provide(layer))
      const roles = yield* Effect.all([rolesOf(Accounts.carol.address), rolesOf(Accounts.alice.address)])
      const eth = yield* Records.getAddress({ name }).pipe(Effect.provide(layer))

      assert.deepStrictEqual(codesOf(plan), ["RESOLVER_SHARING_UNCHECKED"])
      assert.deepStrictEqual(roles, [Role.all, 0n])
      assert.strictEqual(eth, Accounts.carol.address)
    }))

  it.effect("keeps an operator's record roles when it hands a name over to itself", () =>
    Effect.gen(function*() {
      const { l1, layer } = yield* signerOn(Accounts.alice)
      const operator = yield* signerOn(Accounts.bob)
      const { name } = yield* l1.fixtures.byId("v2.registered")
      const { value } = yield* Write.send(Resolver.deploy({ name })).pipe(Effect.provide(layer))
      yield* l1.send({
        account: Accounts.alice,
        to: value.resolver,
        data: encodeFunctionData({
          abi: Abis.v2.permissionedResolver,
          functionName: "grantRootRoles",
          args: [Role.all, Accounts.bob.address]
        })
      })
      yield* l1.send({
        account: Accounts.alice,
        to: l1.ensV2.ethRegistry.address,
        data: encodeFunctionData({
          abi: Abis.v2.permissionedRegistry,
          functionName: "setApprovalForAll",
          args: [Accounts.bob.address, true]
        })
      })

      const [owner, url] = yield* Effect.gen(function*() {
        yield* Write.send(Name.transfer({ name, to: Accounts.bob.address, records: "handover" }))
        yield* Write.send(Records.set({ name, texts: { url: "https://bob.example" } }))

        return [(yield* Name.get({ name })).owner, yield* Records.getText({ name, key: "url" })]
      }).pipe(Effect.provide(operator.layer))

      assert.deepStrictEqual([owner, url], [Accounts.bob.address, "https://bob.example"])
    }))

  it.effect(
    "takes a name or a padded address as the recipient, and refuses zero and the current holder",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")
        const records = yield* l1.fixtures.byId("records.v2")

        const errors = yield* Effect.forEach(
          ["0x0000000000000000000000000000000000000000", Accounts.alice.address, "nobody-here.eth"],
          (to) => Effect.flip(Write.prepare(Name.transfer({ name, to }))).pipe(Effect.provide(layer))
        )
        const padded = yield* Write.prepare(Name.transfer({ name, to: `  ${Accounts.bob.address}\n` })).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(Name.transfer({ name, to: records.name })).pipe(Effect.provide(layer))
        const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(errors.map((error) => error.reason._tag), [
          "InvalidAddress",
          "InvalidArgument",
          "InvalidAddress"
        ])
        assert.strictEqual(selectorOf(padded).length, 1)
        // `records-v2.eth` resolves to bob.
        assert.strictEqual(state.owner, Accounts.bob.address)
      }),
    { meta: { cases: ["A09"] } }
  )

  it.effect(
    "refuses a transfer planned before the seller revoked a delegate's role, before any transaction",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(Accounts.alice)
        const fixture = yield* l1.fixtures.byId("v2.regenerated")
        const tokenId = BigInt(String(fixture.facts["tokenId"]))

        // Carol holds a role on the name, so the plan moves it with `unsafeTransfer`.
        const plan = yield* Write.prepare(Name.transfer({ name: fixture.name, to: Accounts.bob.address })).pipe(
          Effect.provide(layer)
        )
        // The front-run: revoking a role in the regeneration set burns the token and mints it under a new ID.
        yield* l1.send({
          account: Accounts.alice,
          to: l1.ensV2.ethRegistry.address,
          data: encodeFunctionData({
            abi: Abis.v2.permissionedRegistry,
            functionName: "revokeRoles",
            args: [tokenId, Roles.registry.setSubregistry, Accounts.carol.address]
          })
        })
        const nonce = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))
        const error = yield* Effect.flip(Write.send(plan)).pipe(Effect.provide(layer))
        const after = yield* l1.use((client) => client.getTransactionCount({ address: Accounts.alice.address }))
        const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(selectorOf(plan), [unsafeTransfer])
        assert.deepInclude(error, { _tag: "PlanError", planId: plan.id })
        assert.strictEqual(error.reason._tag, "PlanStale")
        assert.strictEqual(after, nonce)
        assert.strictEqual(state.owner, Accounts.alice.address)
      }),
    { meta: { cases: ["W25"] } }
  )
})
