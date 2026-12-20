import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import { Registry, Role, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { getAddress, labelhash } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { signerOn } from "../writes/writes.test-utils.ts"

DevnetTest.layer(Mainnet)("Registry.deploy and Registry.attach on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "deploys a registry with grants under a name, and replaces it only when asked",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v2.registered")

          const first = yield* Write.send(
            Registry.deploy({ attachTo: name, grants: [{ account: accounts.bob.address, roles: ["registrar"] }] })
          ).pipe(Effect.provide(layer))
          const attached = yield* Registry.get({ name, strict: true }).pipe(Effect.provide(layer))
          const granted = yield* l1.use((client) =>
            client.readContract({
              address: first.value.registry,
              abi: Abis.v2.userRegistry,
              functionName: "hasRootRoles",
              args: [Roles.registry.registrar, accounts.bob.address]
            })
          )
          const second = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))
          const refused = yield* Effect.flip(
            Write.prepare(Registry.attach({ name, registry: second.value.registry }))
          ).pipe(Effect.provide(layer))
          yield* Write.send(Registry.attach({ name, registry: second.value.registry, replace: true }))
            .pipe(Effect.provide(layer))
          const replaced = yield* Registry.get({ name, strict: true }).pipe(Effect.provide(layer))
          const orphaned = yield* Registry.get({ registry: first.value.registry }).pipe(Effect.provide(layer))

          assert.deepInclude(attached, {
            address: first.value.registry,
            kind: "user",
            canonicalName: name,
            emancipated: false
          })
          assert.deepStrictEqual(attached.upgrade, {
            latest: attached.implementation,
            eligible: false,
            blocker: "up-to-date"
          })
          assert.isTrue(granted)
          assert.strictEqual(refused._tag, "NameError")
          assert.strictEqual(refused.reason._tag, "SubregistryExists")
          assert.strictEqual(replaced.address, second.value.registry)
          assert.strictEqual(replaced.canonicalName, name)
          // The old registry still names the parent that no longer mounts it, so it has no canonical name.
          assert.strictEqual(orphaned?.parent?.label, name.split(".")[0])
          assert.isNull(orphaned?.canonicalName)
        }),
      { meta: { cases: ["O23"] } }
    )

    it.effect("refuses to attach a contract that is no registry, the root registry or the .eth registry (L15)", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")

        const refusals = yield* Effect.forEach(
          [l1.ensV2.publicResolver.address, l1.ensV2.rootRegistry.address, l1.ensV2.ethRegistry.address],
          (registry) =>
            Effect.flip(Write.prepare(Registry.attach({ name, registry }))).pipe(
              Effect.map((error) => error.reason._tag),
              Effect.provide(layer)
            )
        )

        assert.deepStrictEqual(refusals, ["InvalidAddress", "InvalidAddress", "InvalidAddress"])
      }))

    it.effect("records the parent's label from the LabelStore for a name known by its labelhash (L14)", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.registered")
        const [label] = name.split(".") as [string]
        const deployed = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))

        const plan = yield* Write.prepare(
          Registry.attach({ name: `[${labelhash(label).slice(2)}].eth`, registry: deployed.value.registry })
        ).pipe(Effect.provide(layer))
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const info = yield* Registry.get({ name, strict: true }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(plan.warnings, [])
        assert.strictEqual(plan.steps[0]?.preconditions?.length, 1)
        assert.deepStrictEqual(info.parent, { registry: getAddress(l1.ensV2.ethRegistry.address), label })
        assert.strictEqual(info.canonicalName, name)
      }))

    it.effect(
      "describes one registry under two names, and a parent claim no name mounts",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const linked = yield* l1.fixtures.byId("v2.linked")
          const { name: other } = yield* l1.fixtures.byId("v2.registered")
          const [, ...parentLabels] = linked.name.split(".")
          const canonical = parentLabels.join(".")
          const alias = String(linked.facts["alias"]).split(".").slice(1).join(".")

          const viaCanonical = yield* Registry.get({ name: canonical, strict: true }).pipe(Effect.provide(layer))
          const viaAlias = yield* Registry.get({ name: alias, strict: true }).pipe(Effect.provide(layer))
          // Mounting it under a third name with `setParent` moves its canonical name there; detaching it leaves the
          // claim pointing at a name that no longer mounts it.
          yield* Write.send(Registry.attach({ name: other, registry: viaCanonical.address })).pipe(
            Effect.provide(layer)
          )
          const moved = yield* Registry.get({ name: alias, strict: true }).pipe(Effect.provide(layer))
          yield* Write.send(Registry.attach({ name: other, registry: null })).pipe(Effect.provide(layer))
          const claimed = yield* Registry.get({ name: alias, strict: true }).pipe(Effect.provide(layer))

          assert.strictEqual(viaAlias.address, viaCanonical.address)
          assert.strictEqual(viaCanonical.canonicalName, canonical)
          assert.strictEqual(viaAlias.canonicalName, canonical)
          assert.strictEqual(moved.canonicalName, other)
          assert.strictEqual(claimed.parent?.label, other.split(".")[0])
          assert.isNull(claimed.canonicalName)
        }),
      { meta: { cases: ["O20", "O21", "O22"] } }
    )

    it.effect("refuses an ENSv1 name, which has no subregistry", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const deployed = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))

        const error = yield* Effect.flip(Write.prepare(Registry.attach({ name, registry: deployed.value.registry })))
          .pipe(Effect.provide(layer))

        assert.strictEqual(error._tag, "NameError")
        assert.strictEqual(error.reason._tag, "UnsupportedProtocol")
      }))

    it.effect("refuses an account that may not set the name's subregistry before signing", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.bob)
        const { name } = yield* l1.fixtures.byId("v2.registered")

        const error = yield* Effect.flip(Write.prepare(Registry.deploy({ attachTo: name }))).pipe(Effect.provide(layer))

        assert.strictEqual(error._tag, "AuthorizationError")
        assert.strictEqual(error.reason._tag, "MissingRoles")
      }))

    it.effect(
      "refuses the token owner who gave up the subregistry role before signing, though it still owns the token",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { name } = yield* l1.fixtures.byId("v2.registered")
          const { value } = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))
          yield* Write.send(
            Role.revoke({ holder: accounts.alice.address, target: "registry", name, roles: ["setSubregistry"] })
          ).pipe(Effect.provide(layer))

          const error = yield* Effect.flip(Write.prepare(Registry.attach({ name, registry: value.registry })))
            .pipe(Effect.provide(layer))
          const registry = { address: l1.ensV2.ethRegistry.address, abi: Abis.v2.permissionedRegistry } as const
          const tokenId = yield* l1.use((client) =>
            client.readContract({ ...registry, functionName: "findTokenId", args: [name.split(".")[0] ?? ""] })
          )
          const owner = yield* l1.use((client) =>
            client.readContract({ ...registry, functionName: "ownerOf", args: [tokenId] })
          )

          assert.strictEqual(error._tag, "AuthorizationError")
          assert.strictEqual(error.reason._tag, "MissingRoles")
          assert.deepStrictEqual(error.reason._tag === "MissingRoles" ? error.reason.roleNames : [], ["setSubregistry"])
          assert.strictEqual(owner, accounts.alice.address)
        }),
      { meta: { cases: ["W34"] } }
    )

    it.effect("attaches a registry without its parent when the name's label is unknown, and warns", () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name, facts } = yield* l1.fixtures.byId("v2.unlabelled")
        const { value } = yield* Write.send(Registry.deploy()).pipe(Effect.provide(layer))

        const plan = yield* Write.prepare(Registry.attach({ name, registry: value.registry })).pipe(
          Effect.provide(layer)
        )
        yield* Write.send(plan).pipe(Effect.provide(layer))
        const mounted = yield* l1.use((client) =>
          client.readContract({
            address: l1.ensV2.ethRegistry.address,
            abi: Abis.v2.permissionedRegistry,
            functionName: "getSubregistry",
            args: [String(facts["label"])]
          })
        )
        const info = yield* Registry.get({ registry: value.registry, strict: true }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(plan.warnings.map((warning) => warning.code), ["REGISTRY_PARENT_UNSET"])
        assert.strictEqual(getAddress(mounted), getAddress(value.registry))
        assert.isNull(info.parent)
      }))
  })
})
