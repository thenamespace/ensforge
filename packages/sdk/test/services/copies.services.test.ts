import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import { Name, Records, Registry, Resolver, Write } from "@ensforge/sdk/effect"
import { Accounts } from "@ensforge/testing"
import { Indexed } from "@ensforge/testing/EnsDevnet"
import { factAddress } from "@ensforge/testing/Fixtures"
import { texts } from "@ensforge/testing/internal/fixtures/values"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { getAddress, hexToBigInt, labelhash, zeroAddress } from "viem"

import { indexedSigner } from "./bigname.test-utils.ts"
import { Bigname } from "./Bigname.ts"

// Copies whose keys only an indexer lists: a name's records to a new resolver, a registry's subnames to a new
// registry. Nothing reverts in this lane, so each test changes fixtures no other test here touches.
DevnetTest.layer(Indexed)("copies that ask bigname what to carry over", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "copies every record bigname lists to a new resolver, and refuses an off-chain resolver's",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name } = yield* l1.fixtures.byId("records.v1")
          const offchain = yield* l1.fixtures.byId("migration.records.offchain")
          yield* bigname.waitForIndexed()

          const { preview, offchainPreview, refused, profile } = yield* Effect.gen(function*() {
            const preview = yield* Resolver.getRecordCopy({ name })
            const offchainPreview = yield* Resolver.getRecordCopy({ name: offchain.name })
            const { value } = yield* Write.send(Resolver.deploy())
            const refused = yield* Effect.flip(
              Write.prepare(Resolver.set({ name: offchain.name, resolver: value.resolver, records: "copy" }))
            )
            yield* Write.send(
              Resolver.set({ name, resolver: value.resolver, records: "copy", allowIncompleteRecords: true })
            )
            const profile = yield* Records.get({ name, texts: Object.keys(texts) })

            return { preview, offchainPreview, refused, profile }
          }).pipe(Effect.provide(layer))

          // The fixture's texts are not all common keys: only bigname's inventory names them.
          assert.deepStrictEqual(preview.records.texts, texts)
          assert.isFalse(offchainPreview.complete)
          assert.strictEqual(refused.reason._tag, "RecordsUnknown")
          assert.deepStrictEqual(profile.texts, texts)
        }),
      { meta: { cases: ["R36", "R37"] } }
    )

    it.effect(
      "moves a name's subnames to a new registry with their roles and registries, switching it last",
      () =>
        Effect.gen(function*() {
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name: deep, facts } = yield* l1.fixtures.byId("v2.subnames")
          const parent = deep.split(".").slice(2).join(".")
          const childRegistry = factAddress(facts, "registry")
          yield* bigname.waitForIndexed()

          const { sent, info, deepState } = yield* Effect.gen(function*() {
            const sent = yield* Write.send(Registry.replace({ name: parent }))
            const info = yield* Registry.get({ name: parent, strict: true })
            const deepState = yield* Name.get({ name: deep })

            return { sent, info, deepState }
          }).pipe(Effect.provide(layer))
          const { owner, subregistry, roles, childParent, senderRoot } = yield* Effect.all({
            owner: l1.use((client) =>
              client.readContract({
                address: sent.value.registry,
                abi: Abis.v2.userRegistry,
                functionName: "findOwner",
                args: ["sub"]
              })
            ),
            subregistry: l1.use((client) =>
              client.readContract({
                address: sent.value.registry,
                abi: Abis.v2.userRegistry,
                functionName: "getSubregistry",
                args: ["sub"]
              })
            ),
            roles: l1.use((client) =>
              client.readContract({
                address: sent.value.registry,
                abi: Abis.v2.userRegistry,
                functionName: "hasRoles",
                args: [hexToBigInt(labelhash("sub")), Roles.enhancedAccessControl.allRoles, Accounts.alice.address]
              })
            ),
            childParent: l1.use((client) =>
              client.readContract({ address: childRegistry, abi: Abis.v2.userRegistry, functionName: "getParent" })
            ),
            senderRoot: l1.use((client) =>
              client.readContract({
                address: sent.value.registry,
                abi: Abis.v2.userRegistry,
                functionName: "hasRootRoles",
                args: [Roles.registry.registrar, Accounts.alice.address]
              })
            )
          })

          assert.deepStrictEqual(sent.plan.steps.map((step) => step.id), ["deploy", "copy", "switch"])
          assert.strictEqual(info.address, sent.value.registry)
          assert.strictEqual(info.build, "latest")
          assert.strictEqual(owner, Accounts.alice.address)
          assert.strictEqual(getAddress(subregistry), getAddress(childRegistry))
          assert.isTrue(roles)
          assert.deepStrictEqual([getAddress(childParent[0]), childParent[1]], [sent.value.registry, "sub"])
          assert.isTrue(senderRoot)
          assert.strictEqual(deepState.owner, Accounts.bob.address)
        }),
      { meta: { cases: ["H27"] } }
    )

    it.effect(
      "finishes a replacement stopped part way through its copy, without deploying or copying again",
      () =>
        Effect.gen(function*() {
          // The wallet approves the deploy, the registry's `setParent` and one of the two subnames, then stops.
          const stopping = yield* indexedSigner(Accounts.alice, { rejectAfter: 3 })
          const { l1, layer, bigname } = yield* indexedSigner(Accounts.alice)
          const { name: child, facts } = yield* l1.fixtures.byId("v2.linked")
          const parent = child.split(".").slice(2).join(".")
          const shared = factAddress(facts, "registry")
          yield* bigname.waitForIndexed()

          const registry = yield* Effect.gen(function*() {
            const stopped = yield* Effect.flip(Write.send(Registry.replace({ name: parent })))
            const progress = yield* Write.getProgress({ id: stopped.planId ?? "" })

            return progress.plan.deploys[0]?.address ?? zeroAddress
          }).pipe(Effect.provide(stopping.layer))
          const { refused, finished, info } = yield* Effect.gen(function*() {
            const refused = yield* Effect.flip(Write.prepare(Registry.replace({ name: parent, registry: shared })))
            const finished = yield* Write.send(Registry.replace({ name: parent, registry }))
            const info = yield* Registry.get({ name: parent, strict: true })

            return { refused, finished, info }
          }).pipe(Effect.provide(layer))
          const { owners, sharedParent } = yield* Effect.all({
            owners: Effect.forEach(["a", "alias"], (label) =>
              l1.use((client) =>
                client.readContract({
                  address: registry,
                  abi: Abis.v2.userRegistry,
                  functionName: "findOwner",
                  args: [label]
                })
              )),
            sharedParent: l1.use((client) =>
              client.readContract({ address: shared, abi: Abis.v2.userRegistry, functionName: "getParent" })
            )
          })

          assert.strictEqual(refused.reason._tag, "InvalidArgument")
          assert.deepStrictEqual(finished.plan.steps.map((step) => [step.id, step.calls.length]), [
            ["copy", 1],
            ["switch", 2]
          ])
          assert.strictEqual(finished.value.registry, registry)
          assert.strictEqual(info.address, registry)
          assert.deepStrictEqual(owners, [Accounts.alice.address, Accounts.alice.address])
          assert.deepStrictEqual([getAddress(sharedParent[0]), sharedParent[1]], [registry, "a"])
        }),
      { meta: { cases: ["H28"] } }
    )
  })
})
