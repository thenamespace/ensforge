import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Roles from "@ensforge/contracts/Roles"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { type Address, encodeFunctionData, isAddressEqual, maxUint64, namehash, zeroAddress } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import type * as Migration from "../../Migration.ts"
import * as MigrationError from "../../MigrationError.ts"
import type * as Plan from "../../Plan.ts"
import { nonZero } from "../address.ts"
import { load, type Loaded } from "../name/load.ts"
import { encodedLabel, invalidName, normalize } from "../name/normalize.ts"
import { partsOf } from "../name/parts.ts"
import { staleBy } from "../plan/earlier.ts"
import { deployUserRegistry, rootRoles } from "../registry/deploy.ts"
import { hasCode } from "../reverse/calls.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import * as V2Calls from "../subname/v2Calls.ts"
import * as WrapperFuses from "../wrapper/fuses.ts"
import { discoverSubnames } from "./discover.ts"
import type { Context, Contribution, Inspection, Part } from "./model.ts"
import { landingRegistry } from "./moves.ts"
import { newOwner } from "./recipient.ts"
import { isEmancipatedChild } from "./route.ts"
import { predictWrapperRegistry } from "./wrapperRegistry.ts"

// The sender recreates subnames in registries others own: it holds these only until it is done.
const recreationRoles = Roles.registry.registrar | Roles.registry.registrarAdmin | Roles.registry.setParent
  | Roles.registry.setParentAdmin

/**
 * Where a level of subnames is registered: a UserRegistry, or a locked name's WrapperRegistry with the name's
 * NameWrapper fuses. Only the locked name's new owner can register there (`ownerSends`).
 *
 * @internal
 */
export type Target =
  | { readonly _tag: "user" }
  | {
    readonly _tag: "wrapper"
    readonly parent: string
    readonly fuses: number
    readonly ownerSends: boolean
    readonly rule: Deployments.Capabilities["wrapperRegistryMigratableChild"]
  }

/**
 * What happens to one ENSv1 subname when its parent migrates: registered with an expiry (`extended` when a passed
 * wrapper expiry is replaced by none), left behind with a reason, or migrated by its own holder (`separate`).
 *
 * @internal
 */
export type Fate =
  | { readonly _tag: "register"; readonly expiry: bigint; readonly extended: boolean }
  | { readonly _tag: "leave"; readonly reason: string }
  | { readonly _tag: "separate" }

/**
 * The fate of `child` in `target`.
 *
 * **Details**
 *
 * D11.2: a WrapperRegistry refuses to register a child it counts as migratable (`NameRequiresMigration`):
 * `LibMigration.isEmancipatedChild` of its `getData` fuses, which the NameWrapper clears once the child's expiry passes.
 * Wrapped, its holder migrates it. Unwrapped (abandoned), it cannot migrate, so it stays on ENSv1 until then.
 *
 * @internal
 */
export const fateOf = (child: Loaded, target: Target): Fate => {
  const { data, kind, state } = child
  const wrapper = data.v1?.wrapper
  const wrapped = kind === "v1-wrapped"

  if (data.parts.encodedLabel) {
    return { _tag: "leave", reason: "only its labelhash is known, and ENSv2 needs its label" }
  }
  if (target._tag === "wrapper" && wrapper !== undefined && isEmancipatedChild(wrapper.fuses)) {
    if (wrapped) return { _tag: "separate" }
    // Mainnet's WrapperRegistry from before contracts-v2 v2.0.2 counts a child only while it has an ENSv1 owner.
    if (target.rule === "emancipated" || nonZero(data.v1?.registryOwner) !== null) {
      const until = new Date(Number(wrapper.expiry) * 1000).toISOString()

      return {
        _tag: "leave",
        reason: `it keeps PARENT_CANNOT_CONTROL until ${until}; ENSv2 resolves it through the ENSv1 resolver until then`
      }
    }
  }
  if (kind !== "v1-unwrapped" && !wrapped) return { _tag: "leave", reason: "it is not an ENSv1 name" }
  if (state.owner === null) return { _tag: "leave", reason: "it has no owner on ENSv1" }
  if (target._tag === "wrapper" && WrapperFuses.has(target.fuses, "cannotCreateSubdomain")) {
    return { _tag: "leave", reason: `${target.parent} burned cannotCreateSubdomain` }
  }
  if (target._tag === "wrapper" && !target.ownerSends) {
    return { _tag: "leave", reason: `only ${target.parent}'s new owner can register it in its WrapperRegistry` }
  }
  if (target._tag === "user" && wrapped && wrapper !== undefined && wrapper.fuses !== 0) {
    return { _tag: "leave", reason: "it is wrapped with fuses, which a UserRegistry cannot keep" }
  }

  // L22: a wrapped child keeps a future wrapper expiry. A passed or zero one cannot be set, and an unwrapped child has
  // none, so they never expire, as they kept resolving on ENSv1.
  const wrapperExpiry = wrapped && wrapper !== undefined ? wrapper.expiry : BigInt(0)
  if (wrapperExpiry > data.now) return { _tag: "register", expiry: wrapperExpiry, extended: false }

  return { _tag: "register", expiry: maxUint64, extended: wrapped && wrapperExpiry !== BigInt(0) }
}

/**
 * The full, normalized names of `subnames`, given in full or relative to `name`, deduplicated. ENSv2 registers a
 * subname by its label, so one listed by its labelhash is refused.
 *
 * @internal
 */
export const listedSubnames = (
  name: string,
  subnames: ReadonlyArray<string>,
  context: EnsforgeError.Context
): Result.Result<ReadonlyArray<string>, InputError.InputError> => {
  const tld = name.slice(name.lastIndexOf(".") + 1)

  return Result.map(
    Result.all(
      Arr.map(
        subnames,
        (input) =>
          Result.flatMap(normalize(input, context), (normalized): Result.Result<string, InputError.InputError> => {
            const relative = Str.endsWith(`.${name}`)(normalized) ? normalized.slice(0, -name.length - 1) : normalized
            // A full name under another parent would otherwise read as a relative one.
            if (relative === "" || relative === name || relative === tld || Str.endsWith(`.${tld}`)(relative)) {
              return Result.fail(invalidName(input, { detail: `it is not a subname of ${name}` }, context))
            }
            if (
              Arr.some(Str.split(".")(relative), (label) => encodedLabel.test(label))
            ) {
              return Result.fail(invalidName(input, { detail: "ENSv2 registers a subname by its label" }, context))
            }

            return Result.succeed(`${relative}.${name}`)
          })
      )
    ),
    Arr.dedupe
  )
}

const parentOf = (name: string): string => name.slice(name.indexOf(".") + 1)

/**
 * Plans the recreation of a migrating name's ENSv1 subnames, listed or found by the indexer, at any depth, as the ENS
 * app does: each keeps its ENSv1 holder and resolver, with every role.
 *
 * **Details**
 *
 * An unlocked name, a detached child included (H11), gets a UserRegistry. A locked one registers its children in its
 * WrapperRegistry once it migrated, which only its new owner can do, and not after `cannotCreateSubdomain` (M21). Every
 * recreated subname with subnames of its own gets a UserRegistry owned by its holder (M19). Registries follow the ENS
 * app's salt, so an interrupted run finds them again. A migrated name (a resume) registers in the subregistry it has.
 * Subnames that cannot be recreated fail the plan with `subnames-left-behind` unless `allowLeavingSubnames`.
 *
 * @internal
 */
export const planRecreation = Effect.fnUntraced(function*(
  context: Context,
  inspection: Inspection,
  input: Migration.NameInput
): Effect.fn.Return<Contribution, EnsforgeError.EnsforgeError> {
  const { reader, sender } = context
  const v2 = reader.ens.deployment.v2
  if (v2 === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv2 migration" }),
      ...reader.context
    })
  }

  const { name } = inspection.parts
  const { state } = inspection.loaded
  const migrated = inspection.status.status === "migrated"
  const owner = migrated ? state.owner ?? context.signer : newOwner(context.options, inspection, context.signer)
  // The registry the name lives in after migrating: a locked child's is its parent's WrapperRegistry.
  const home = migrated ? state.registry ?? undefined : yield* landingRegistry(context, inspection)
  if (home === undefined) {
    return yield* new MigrationError.MigrationError({
      reason: new MigrationError.NotEligible({ name, blockers: ["parent-not-migrated"] }),
      ...reader.context
    })
  }
  const wrapperRegistry = !inspection.locked
    ? null
    : migrated
    ? state.subregistry
    : (yield* predictWrapperRegistry(reader, inspection.parts, home)) ?? null
  const existing = migrated && !inspection.locked ? state.subregistry : null

  const listed = typeof input === "string" ? undefined : input.subnames
  const discovered = listed === undefined ? yield* discoverSubnames(reader, name) : null
  if (listed === undefined && discovered === null) {
    return {
      parts: [],
      deploys: [],
      warnings: [{
        code: "SUBNAMES_NOT_RECREATED",
        message: `Subnames of ${name} are not carried over unless listed in \`subnames\` or found by an indexer.`
      }],
      leftBehind: [],
      expectation: { subregistry: wrapperRegistry ?? existing, subnames: [] }
    }
  }

  const given = listed === undefined
    ? Arr.filter(discovered ?? [], Str.endsWith(`.${name}`))
    : yield* Effect.fromResult(listedSubnames(name, listed, reader.context))
  // Every level between the name and a listed subname is recreated too.
  const names = Arr.dedupe(Arr.flatMap(given, (subname) => {
    const labels = Str.split(".")(subname.slice(0, -name.length - 1))

    return Arr.map(labels, (_, index) => `${Arr.join(labels.slice(index), ".")}.${name}`)
  }))
  const loaded = new Map(
    yield* Effect.forEach(names, (each) => Effect.map(load(reader, partsOf(each)), (child) => [each, child] as const), {
      concurrency: "unbounded"
    })
  )

  const moved = Arr.findFirst(names, (each) => loaded.get(each)?.planned.owner !== undefined)
  if (Option.isSome(moved)) {
    return yield* staleBy(
      { ...reader, context: { ...reader.context, ensName: moved.value } },
      `an earlier write of the same send creates ${moved.value} or changes its owner, whom the migration of ${name} `
        + "recreates it for; send that one first"
    )
  }

  // Parents before children: a level registers in the registry its parent gets.
  const leftBehind: Array<Migration.LeftBehind> = []
  const warnings: Array<Plan.Warning> = []
  const registered: Array<{ readonly child: Loaded; readonly expiry: bigint }> = []
  const levels: Array<{ readonly name: string; readonly target: Target }> = [{
    name,
    target: wrapperRegistry === null ? { _tag: "user" } : {
      _tag: "wrapper",
      parent: name,
      fuses: inspection.fuses,
      ownerSends: isAddressEqual(owner, sender),
      rule: v2.capabilities.wrapperRegistryMigratableChild
    }
  }]
  for (let level = levels.shift(); level !== undefined; level = levels.shift()) {
    for (const each of Arr.filter(names, (candidate) => parentOf(candidate) === level.name)) {
      const child = loaded.get(each) as Loaded
      const fate = fateOf(child, level.target)
      if (fate._tag === "leave") {
        leftBehind.push({ name: each, reason: fate.reason })
        for (const below of Arr.filter(names, Str.endsWith(`.${each}`))) {
          leftBehind.push({ name: below, reason: `${each} is left behind` })
        }
        continue
      }
      // A holder migrating the child in this run needs no telling.
      if (fate._tag === "separate") {
        if (!Arr.some(context.inspections, (other) => other.parts.name === each)) {
          warnings.push({
            code: "SUBNAMES_MIGRATE_SEPARATELY",
            message: `${each} is emancipated: its holder migrates it, with its subnames, once ${name} has migrated.`
          })
        }
        continue
      }
      if (fate.extended) {
        warnings.push({
          code: "SUBNAME_EXPIRY_EXTENDED",
          message: `${each}'s wrapper expiry has passed, so it is recreated without an expiry.`
        })
      }
      registered.push({ child, expiry: fate.expiry })
      levels.push({ name: each, target: { _tag: "user" } })
    }
  }

  if (leftBehind.length > 0 && context.options.allowLeavingSubnames !== true) {
    return yield* new MigrationError.MigrationError({
      reason: new MigrationError.NotEligible({
        name,
        blockers: ["subnames-left-behind"],
        detail: Arr.join(Arr.map(leftBehind, (each) => `${each.name}: ${each.reason}`), "; ")
      }),
      ...reader.context
    })
  }

  // A registry for each level that registers subnames, owned by the level's holder. The sender holds recreation
  // roles on the registries of others until it is done.
  const holderOf = (level: string): Address => level === name ? owner : loaded.get(level)?.state.owner as Address
  const deploymentOf = (level: string) =>
    deployUserRegistry(v2, {
      deployer: sender,
      owners: [holderOf(level)],
      emancipated: false,
      salt: VerifiableProxy.migrationUserRegistrySalt(namehash(level)),
      grants: isAddressEqual(holderOf(level), sender) ? [] : [{ account: sender, roleBitmap: recreationRoles }]
    })
  const levelsWithRegistry = Arr.dedupe(
    Arr.filter(
      Arr.map(registered, ({ child }) => parentOf(child.data.parts.name)),
      (level) => level !== name || wrapperRegistry === null
    )
  )
  const registryOf = (level: string): Address =>
    level === name ? wrapperRegistry ?? existing ?? deploymentOf(level).address : deploymentOf(level).address

  const registersInto = (level: string): ReadonlyArray<Plan.Call> =>
    Arr.map(
      Arr.filter(registered, ({ child }) => parentOf(child.data.parts.name) === level),
      ({ child, expiry }) =>
        V2Calls.register(registryOf(level), {
          label: child.data.parts.label,
          owner: child.state.owner as Address,
          subregistry: Arr.contains(levelsWithRegistry, child.data.parts.name)
            ? registryOf(child.data.parts.name)
            : zeroAddress,
          resolver: child.state.resolver ?? zeroAddress,
          roleBitmap: rootRoles(false),
          expiry
        })
    )

  const setup: Array<Plan.Call> = []
  const deploys: Array<Plan.Deployment> = []
  const recreation: Array<Plan.Call> = []
  for (const level of levelsWithRegistry) {
    const registry = registryOf(level)
    const reused = level === name && existing !== null
    if (!reused && !(yield* hasCode(reader, registry))) {
      setup.push(deploymentOf(level).call)
      deploys.push({ contract: "registry", address: registry })
    } else if (!reused) {
      // Deployed by an interrupted run: it must belong to the same holder.
      const owns = yield* readContractOrUndefined(reader, {
        address: registry,
        abi: Abis.v2.userRegistry,
        functionName: "hasRootRoles",
        args: [rootRoles(false), holderOf(level)]
      })
      if (owns !== true) {
        return yield* new MigrationError.MigrationError({
          reason: new MigrationError.NotEligible({
            name,
            blockers: ["registry-conflict"],
            detail: `an earlier migration created the registry of ${level} for another holder`
          }),
          ...reader.context,
          contract: registry
        })
      }
    }
    if (!reused) {
      recreation.push({
        to: registry,
        data: encodeFunctionData({
          abi: Abis.v2.userRegistry,
          functionName: "setParent",
          args: [level === name ? home : registryOf(parentOf(level)), partsOf(level).label]
        }),
        value: BigInt(0)
      })
    }
    recreation.push(...registersInto(level))
    if (!reused && !isAddressEqual(holderOf(level), sender)) {
      recreation.push({
        to: registry,
        data: encodeFunctionData({
          abi: Abis.v2.userRegistry,
          functionName: "revokeRootRoles",
          args: [recreationRoles, sender]
        }),
        value: BigInt(0)
      })
    }
  }

  const { depth } = inspection
  const parts: Array<Part> = [
    { kind: "setup", name, depth, calls: setup },
    { kind: "subnames", name, depth, calls: recreation },
    { kind: "wrapped-subnames", name, depth, calls: wrapperRegistry === null ? [] : registersInto(name) }
  ]

  return {
    parts: Arr.filter(parts, (part) => part.calls.length > 0),
    deploys,
    warnings,
    leftBehind,
    expectation: {
      subregistry: wrapperRegistry ?? existing ?? (Arr.contains(levelsWithRegistry, name) ? registryOf(name) : null),
      subnames: Arr.map(
        registered,
        ({ child }) => ({ name: child.data.parts.name, owner: child.state.owner as Address })
      )
    }
  }
})
