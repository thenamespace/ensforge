import { assert, describe, it } from "@effect/vitest"
import * as Abis from "@ensforge/contracts/Abis"
import * as Deployments from "@ensforge/contracts/Deployments"
import * as Fuses from "@ensforge/contracts/Fuses"
import * as Roles from "@ensforge/contracts/Roles"
import { Ensforge } from "@ensforge/sdk"
import { planManager } from "@ensforge/sdk/internal/migration/manager"
import type { Context, Inspection } from "@ensforge/sdk/internal/migration/model"
import { chunkByBytes } from "@ensforge/sdk/internal/migration/recordCopy"
import { planResolver } from "@ensforge/sdk/internal/migration/resolverStep"
import type { Loaded } from "@ensforge/sdk/internal/name/load"
import { partsOf } from "@ensforge/sdk/internal/name/parts"
import { make as makeReader } from "@ensforge/sdk/internal/rpc/reader"
import type * as Migration from "@ensforge/sdk/Migration"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, decodeFunctionData, type Hex, hexToBigInt } from "viem"
import { mainnet } from "viem/chains"

const v2 = Deployments.mainnet.v2
const signer: Address = "0x000000000000000000000000000000000000a11c"
const bob: Address = "0x000000000000000000000000000000000000b0b0"
const routeAccount: Address = "0x00000000000000000000000000000000000000bb"
const manager: Address = "0x000000000000000000000000000000000000cafE"
const ensV1Resolver: Address = "0x00000000000000000000000000000000000000e1"
// No indexer, and no request is made: every case here fails or plans before reading the chain.
const reader = Result.getOrThrow(makeReader(Ensforge.make({ chain: mainnet }), {}, { operation: "Migration.migrate" }))

const inspection = (options: {
  readonly plan: Migration.ResolverPlan
  readonly status?: Migration.Status["status"]
  readonly fuses?: number
  readonly publicResolver?: boolean
  readonly current?: Address | null
  readonly state?: Partial<Loaded["state"]>
}): Inspection => {
  const parts = partsOf("name.eth")

  return {
    status: {
      name: parts.name,
      status: options.status ?? "eligible",
      route: "unwrapped",
      blockers: [],
      owner: signer,
      manager,
      fuses: null,
      expiry: null,
      reservationExpiry: null,
      resolver: { current: options.current === undefined ? ensV1Resolver : options.current, plan: options.plan },
      after: { registry: null, subregistry: null, expiry: null, roles: [] }
    },
    loaded: { planned: {}, state: { owner: signer, resolver: null, ...options.state } } as Loaded,
    parts,
    node: parts.node,
    fuses: options.fuses ?? 0,
    locked: false,
    emancipated: false,
    holder: signer,
    publicResolver: options.publicResolver ?? false,
    depth: 0,
    inGrace: false
  }
}

const context = (options: Partial<Migration.migrate.Options> = {}, routed = false): Context => ({
  reader,
  signer,
  sender: routed ? routeAccount : signer,
  routed,
  options: { names: "name.eth", ...options },
  inspections: []
})

const records = { texts: { url: "https://name.eth.limo" } }

describe("planResolver", () => {
  it.effect("keeps the current resolver, warning that a public one turns read-only", () =>
    Effect.gen(function*() {
      const custom = yield* planResolver(context(), inspection({ plan: "keep" }), "name.eth")
      const publicOne = yield* planResolver(context(), inspection({ plan: "keep", publicResolver: true }), "name.eth")

      assert.deepStrictEqual(custom.parts, [])
      assert.deepStrictEqual(custom.warnings, [])
      assert.strictEqual(custom.expectation.resolver, ensV1Resolver)
      assert.deepStrictEqual(Arr.map(publicOne.warnings, (warning) => warning.code), ["RECORDS_READ_ONLY"])
    }))

  it.effect("points the name at a given address or at no resolver, copying nothing", () =>
    Effect.gen(function*() {
      const address = yield* planResolver(context({ resolver: bob }), inspection({ plan: "address" }), "name.eth")
      const none = yield* planResolver(context(), inspection({ plan: "none", current: null }), "name.eth")

      assert.deepStrictEqual(address.expectation, { owner: signer, resolver: bob })
      assert.deepStrictEqual(none.expectation, { owner: signer, resolver: null })
      assert.deepStrictEqual([...address.parts, ...none.parts], [])
    }))

  it.effect("refuses the signer's shared resolver for a name migrating to another owner", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(
        planResolver(context({ resolver: "owned", owner: bob }), inspection({ plan: "owned" }), "name.eth")
      )

      assert.strictEqual(error._tag, "InputError")
      assert.strictEqual(error._tag === "InputError" && error.reason._tag, "InvalidArgument")
    }))

  it.effect("fails closed without an indexer, unless the records are given (L19)", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(planResolver(context(), inspection({ plan: "public-v2" }), "name.eth"))
      const given = yield* planResolver(context(), inspection({ plan: "public-v2" }), { name: "name.eth", records })

      assert.strictEqual(error.code, "RECORDS_UNKNOWN")
      assert.strictEqual(
        error._tag === "MigrationError" && error.reason._tag === "RecordsUnknown" && error.reason.keys.length,
        0
      )
      assert.deepStrictEqual(given.expectation.records, records)
    }))

  it.effect("copies a locked cannotSetResolver name's records to PublicResolverV2 after the transfer (H12)", () =>
    Effect.gen(function*() {
      const input = { name: "name.eth", records }
      const eoa = yield* planResolver(context(), inspection({ plan: "public-v2" }), input)
      const routed = yield* planResolver(context({}, true), inspection({ plan: "public-v2" }), input)

      assert.deepStrictEqual(Arr.map(eoa.parts, (part) => part.kind), ["records-after"])
      assert.strictEqual(eoa.parts[0]?.calls[0]?.to, v2.contracts.publicResolver)
      assert.strictEqual(eoa.expectation.resolver, v2.contracts.publicResolver)
      // A route's account writes as the signer's delegate on the node, approved before and revoked after.
      assert.deepStrictEqual(
        Arr.map(routed.parts, (part) => [part.kind, part.from]),
        [["delegate", "signer"], ["records-after", undefined], ["undelegate", "signer"]]
      )
      const approve = decodeFunctionData({ abi: Abis.v2.publicResolver, data: routed.parts[0]!.calls[0]!.data })
      assert.deepStrictEqual(approve.args, [inspection({ plan: "public-v2" }).node, routeAccount, true])
    }))

  it.effect("refuses to leave a locked name's records behind for another owner unless allowEmptyResolver (H12)", () =>
    Effect.gen(function*() {
      const input = { name: "name.eth", records }
      const error = yield* Effect.flip(planResolver(context({ owner: bob }), inspection({ plan: "public-v2" }), input))
      const allowed = yield* planResolver(
        context({ owner: bob, allowEmptyResolver: true }),
        inspection({ plan: "public-v2" }),
        input
      )

      assert.strictEqual(error.code, "NOT_ELIGIBLE")
      assert.deepStrictEqual(
        error._tag === "MigrationError" && error.reason._tag === "NotEligible" && error.reason.blockers,
        ["records-not-replayable"]
      )
      assert.deepStrictEqual(allowed.parts, [])
      assert.deepStrictEqual(Arr.map(allowed.warnings, (warning) => warning.code), ["RECORDS_NOT_COPIED"])
    }))

  it.effect("resumes a migrated locked name's PublicResolverV2 copy from given records (M07)", () =>
    Effect.gen(function*() {
      const migrated = inspection({
        plan: "none",
        status: "migrated",
        fuses: Fuses.nameWrapper.cannotUnwrap | Fuses.nameWrapper.cannotSetResolver,
        state: { resolver: v2.contracts.publicResolver }
      })
      const resumed = yield* planResolver(context(), migrated, { name: "name.eth", records })
      const unlocked = yield* planResolver(
        context(),
        { ...migrated, fuses: 0 },
        { name: "name.eth", records }
      )

      assert.deepStrictEqual(Arr.map(resumed.parts, (part) => part.kind), ["records-after"])
      assert.deepStrictEqual(resumed.expectation, { resolver: v2.contracts.publicResolver, records })
      assert.deepStrictEqual(unlocked.parts, [])
    }))
})

describe("planManager", () => {
  it.effect("grants the ENSv1 manager setResolver once the signer holds the name (M29)", () =>
    Effect.gen(function*() {
      const eoa = yield* planManager(context({ preserveManager: true }), inspection({ plan: "keep" }), "name.eth")
      const routed = yield* planManager(context({}, true), inspection({ plan: "keep" }), {
        name: "name.eth",
        preserveManager: true
      })
      const off = yield* planManager(context(), inspection({ plan: "keep" }), "name.eth")

      const grant = decodeFunctionData({ abi: Abis.v2.permissionedRegistry, data: eoa.parts[0]!.calls[0]!.data })
      assert.strictEqual(eoa.parts[0]?.calls[0]?.to, v2.contracts.ethRegistry)
      assert.deepStrictEqual(grant.args, [
        hexToBigInt(partsOf("name.eth").labelhash),
        Roles.registry.setResolver,
        manager
      ])
      assert.strictEqual(eoa.parts[0]?.from, undefined)
      assert.strictEqual(routed.parts[0]?.from, "signer")
      assert.deepStrictEqual(off.parts, [])
    }))

  it.effect("warns MANAGER_NOT_PRESERVED for another owner and for a name already migrated", () =>
    Effect.gen(function*() {
      const other = yield* planManager(
        context({ preserveManager: true, owner: bob }),
        inspection({ plan: "keep" }),
        "name.eth"
      )
      const migrated = yield* planManager(
        context({ preserveManager: true }),
        inspection({ plan: "none", status: "migrated" }),
        "name.eth"
      )

      assert.deepStrictEqual(other.parts, [])
      assert.deepStrictEqual(
        Arr.map([...other.warnings, ...migrated.warnings], (warning) => warning.code),
        ["MANAGER_NOT_PRESERVED", "MANAGER_NOT_PRESERVED"]
      )
    }))
})

describe("chunkByBytes", () => {
  const setter = (bytes: number): Hex => `0x${"ab".repeat(bytes)}`

  it("keeps the setters in order, within 12,000 bytes a chunk, a larger one alone", () => {
    const setters = [setter(5_000), setter(5_000), setter(5_000), setter(20_000), setter(100)]
    const chunks = chunkByBytes(setters)

    assert.deepStrictEqual(chunks.flat(), setters)
    assert.deepStrictEqual(Arr.map(chunks, (chunk) => chunk.length), [2, 1, 1, 1])
  })

  it("makes no chunk of no setters", () => {
    assert.deepStrictEqual(chunkByBytes([]), [])
  })
})
