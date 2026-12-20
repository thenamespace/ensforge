import { assert } from "@effect/vitest"
import { Abis, Roles } from "@ensforge/contracts"
import type { Plan } from "@ensforge/sdk"
import { Migration, Name, Role, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { decodeFunctionData, getAbiItem, getAddress, maxUint64, toFunctionSelector, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import { subnameSigner } from "../subname/subname.test-utils.ts"

const register = toFunctionSelector(getAbiItem({ abi: Abis.v2.permissionedRegistry, name: "register" }))

// The labels a plan registers in any ENSv2 registry.
const registered = (plan: Plan.Plan): ReadonlyArray<string> =>
  Arr.flatMap(plan.steps, (step) =>
    Arr.flatMap(step.calls, (call) => {
      if (!call.data.startsWith(register)) return []
      const decoded = decodeFunctionData({ abi: Abis.v2.permissionedRegistry, data: call.data })

      return decoded.functionName === "register" ? [decoded.args[0]] : []
    }))

DevnetTest.layer(Mainnet)("Migration.migrate subnames on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "recreates subnames at any depth, each registry owned by its holder and none by the sender",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { facts, name } = yield* l1.fixtures.byId("migration.sub.tree")

          const { value } = yield* Write.send(Migration.migrate({
            names: { name, subnames: ["a", "b.a", "c"] },
            resolver: "keep"
          })).pipe(Effect.provide(layer))
          const [a, b, c] = yield* Effect.forEach(
            [facts["a"], facts["b"], facts["c"]],
            (each) => Name.get({ name: String(each) })
          ).pipe(Effect.provide(layer))
          const top = yield* Name.get({ name }).pipe(Effect.provide(layer))
          const senderRoles = yield* Effect.forEach(
            [top.subregistry, a?.subregistry],
            (registry) =>
              Role.get({
                account: accounts.alice.address,
                target: "registry",
                contract: getAddress(registry ?? ""),
                root: true
              })
          ).pipe(Effect.provide(layer))
          const bobRoles = yield* Role.get({
            account: accounts.bob.address,
            target: "registry",
            contract: getAddress(a?.subregistry ?? ""),
            root: true
          }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(value.leftBehind, [])
          assert.deepInclude(a, { kind: "v2-native", owner: accounts.bob.address })
          assert.deepInclude(b, { kind: "v2-native", owner: accounts.carol.address, expiry: null })
          assert.deepInclude(c, { kind: "v2-native", owner: accounts.alice.address, subregistry: null })
          // alice owns her name's registry; on bob's she kept none of the roles she recreated `b.a` with.
          assert.isAbove(senderRoles[0]?.names.length ?? 0, 0)
          assert.deepStrictEqual(senderRoles[1]?.names, [])
          assert.include(bobRoles.names, "registrar")
        }),
      { meta: { cases: ["M19"] } }
    )

    it.effect(
      "registers a locked name's controlled subname in its WrapperRegistry, and never an unwrapped emancipated one",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { facts, name } = yield* l1.fixtures.byId("migration.sub.locked")
          const names = { name, subnames: ["ctl", "stale", "det"] }

          const refused = yield* Effect.flip(Write.prepare(Migration.migrate({ names, resolver: "keep" })))
            .pipe(Effect.provide(layer))
          const { plan, value } = yield* Write.send(
            Migration.migrate({ names, resolver: "keep", allowLeavingSubnames: true })
          ).pipe(Effect.provide(layer))
          const ctl = yield* Name.get({ name: String(facts["ctl"]) }).pipe(Effect.provide(layer))
          const stale = yield* Name.get({ name: String(facts["stale"]) }).pipe(Effect.provide(layer))

          assert.strictEqual(refused.code, "NOT_ELIGIBLE")
          assert.deepStrictEqual(registered(plan), ["ctl"])
          assert.deepStrictEqual(Arr.map(value.leftBehind, (each) => each.name), [String(facts["stale"])])
          assert.include(value.leftBehind[0]?.reason, "keeps PARENT_CANNOT_CONTROL until")
          assert.include(Arr.map(plan.warnings, (warning) => warning.code), "SUBNAMES_MIGRATE_SEPARATELY")
          assert.deepInclude(ctl, { kind: "v2-native", owner: accounts.bob.address })
          assert.strictEqual(stale.protocol, "v1")
        }),
      { meta: { cases: ["M20", "M09"] } }
    )

    it.effect(
      "migrates a locked child with canExtendExpiry to a never-expiring name with the roles its fuses give",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { facts, name } = yield* l1.fixtures.byId("migration.sub.locked")
          const child = String(facts["ext"])

          yield* Write.send(Migration.migrate({ names: { name, subnames: [] }, resolver: "keep" }))
            .pipe(Effect.provide(layer))
          const status = yield* Migration.get({ name: child }).pipe(Effect.provide(layer))
          yield* Write.send(Migration.migrate({ names: { name: child, subnames: [] }, resolver: "keep" }))
            .pipe(Effect.provide(layer))
          const migrated = yield* Name.get({ name: child }).pipe(Effect.provide(layer))
          // The token's own roles, without the root roles alice holds as the parent's owner.
          const tokenRoles = yield* l1.use((client) =>
            client.readContract({
              address: getAddress(migrated.registry ?? zeroAddress),
              abi: Abis.v2.permissionedRegistry,
              functionName: "roles",
              args: [migrated.tokenId ?? 0n, accounts.alice.address]
            })
          )

          assert.strictEqual(status.route, "locked-child")
          // The registry stores `uint64.max`, which ensforge reads as never expiring.
          assert.strictEqual(status.after.expiry, maxUint64)
          assert.deepInclude(migrated, { kind: "v2-migrated", owner: accounts.alice.address, expiry: null })
          assert.strictEqual(
            tokenRoles,
            Arr.reduce(status.after.roles, 0n, (bitmap, role) => bitmap | Roles.registry[role])
          )
        }),
      { meta: { cases: ["T14", "W38"] } }
    )

    it.effect(
      "migrates a detached child with its subnames in a registry of its own",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const bob = yield* subnameSigner(accounts.bob)
          const { facts, name } = yield* l1.fixtures.byId("migration.sub.locked")
          const det = String(facts["det"])

          yield* Write.send(Migration.migrate({ names: { name, subnames: [] }, resolver: "keep" }))
            .pipe(Effect.provide(layer))
          const { value } = yield* Write.send(
            Migration.migrate({ names: { name: det, subnames: ["x"] }, resolver: "keep" })
          )
            .pipe(Effect.provide(bob.layer))
          const detached = yield* Name.get({ name: det }).pipe(Effect.provide(layer))
          const x = yield* Name.get({ name: String(facts["x"]) }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(value.leftBehind, [])
          assert.deepInclude(detached, { owner: accounts.bob.address })
          assert.notStrictEqual(detached.subregistry ?? zeroAddress, zeroAddress)
          assert.deepInclude(x, { kind: "v2-native", owner: accounts.carol.address })
        }),
      { meta: { cases: ["M20", "M:A10"] } }
    )

    it.effect(
      "leaves a locked name's subnames behind once it burned cannotCreateSubdomain",
      () =>
        Effect.gen(function*() {
          const { l1, layer } = yield* subnameSigner(accounts.alice)
          const { facts, name } = yield* l1.fixtures.byId("migration.sub.no-create")
          const names = { name, subnames: ["kid"] }

          const refused = yield* Effect.flip(Write.prepare(Migration.migrate({ names, resolver: "keep" })))
            .pipe(Effect.provide(layer))
          const { value } = yield* Write.send(
            Migration.migrate({ names, resolver: "keep", allowLeavingSubnames: true })
          ).pipe(Effect.provide(layer))

          assert.strictEqual(refused.code, "NOT_ELIGIBLE")
          assert.deepStrictEqual(value.leftBehind, [{
            name: String(facts["kid"]),
            reason: `${name} burned cannotCreateSubdomain`
          }])
        }),
      { meta: { cases: ["M21"] } }
    )
  })
})
