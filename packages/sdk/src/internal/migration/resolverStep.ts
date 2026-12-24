import * as Abis from "@ensforge/contracts/Abis"
import type * as Deployments from "@ensforge/contracts/Deployments"
import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { type Address, encodeAbiParameters, isAddressEqual, keccak256, stringToHex } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Migration from "../../Migration.ts"
import * as MigrationError from "../../MigrationError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import { readRecordCopy } from "../records/copy.ts"
import { recordCalls } from "../records/write/calls.ts"
import { accountResolver } from "../resolver/account.ts"
import { deployPermissionedResolver, writersOf } from "../resolver/deploy.ts"
import { hasCode } from "../reverse/calls.ts"
import { implementationOf } from "../rpc/implementation.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import { has } from "../wrapper/fuses.ts"
import { managerOf } from "./manager.ts"
import type { Context, Contribution, Inspection, Part } from "./model.ts"
import { chunkByBytes, recordsToCopy, recordWrites } from "./recordCopy.ts"
import { delegateCall, isDelegated, publicResolverCopy } from "./routedSteps.ts"

const migrationResolverDomain = keccak256(stringToHex("ensforge.migration.resolver"))

/**
 * The salt of the PermissionedResolver a migration deploys for a name: one per name and deployer, as in 1.2, so an
 * interrupted migration (1.2's included) finds it again.
 *
 * @internal
 */
export const migrationResolverSalt = (node: `0x${string}`): bigint =>
  BigInt(keccak256(encodeAbiParameters([{ type: "bytes32" }, { type: "bytes32" }], [migrationResolverDomain, node])))

/**
 * The record setter roles the ENSv1 manager of a name keeps on its new resolver with `preserveManager` (M29): no
 * admin roles.
 *
 * @internal
 */
export const managerRecordRoles = Roles.resolver.setAddr | Roles.resolver.setText | Roles.resolver.setContenthash
  | Roles.resolver.setAbi | Roles.resolver.setInterface | Roles.resolver.setName | Roles.resolver.setData

const noContribution = (expectation: Contribution["expectation"]): Contribution => ({
  parts: [],
  deploys: [],
  warnings: [],
  leftBehind: [],
  expectation
})

/**
 * The resolver part of a name's migration, by `status.resolver.plan`:
 *
 * - `new`: a PermissionedResolver deployed for the name with its records (`setup`). One an interrupted run deployed is
 *   reused only when it runs the PermissionedResolver implementation and every writer holds every role, else
 *   `resolver-conflict` (L25); the records then go in a `records` step.
 * - `owned`: the signer's shared PermissionedResolver (L24), deployed once per plan, with the records in `records`.
 * - `keep`: the current resolver; an ENSv1 public resolver keeps its records read-only (`RECORDS_READ_ONLY`).
 * - an address: that resolver, nothing copied.
 * - `public-v2`: PublicResolverV2, the records written after the transfer (H12, `routedSteps.ts`).
 * - `none`: no resolver.
 *
 * Records follow `recordsToCopy` and fail closed. A name an interrupted run migrated gets only what is left: the
 * PublicResolverV2 records of a locked `cannotSetResolver` name.
 *
 * @internal
 */
export const planResolver = Effect.fnUntraced(function*(
  context: Context,
  inspection: Inspection,
  input: Migration.NameInput
): Effect.fn.Return<Contribution, EnsforgeError.EnsforgeError> {
  const { reader, signer, sender, options } = context
  const { status } = inspection
  const name = status.name
  const config = typeof input === "string" ? undefined : input
  const v2 = reader.ens.deployment.v2
  if (v2 === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv2 migration" }),
      ...reader.context
    })
  }
  if (status.status === "migrated") return yield* resumeRecords(context, inspection, v2, config?.records)

  const owner = options.owner ?? inspection.holder ?? signer
  const current = status.resolver.current
  const plan = status.resolver.plan
  if (plan === "none") return noContribution({ owner, resolver: null })
  if (plan === "keep") {
    return {
      ...noContribution({ owner, resolver: current }),
      warnings: inspection.publicResolver
        ? [{
          code: "RECORDS_READ_ONLY",
          message: `${name} keeps its ENSv1 public resolver; its records stay readable but can no longer change.`
        }]
        : []
    }
  }
  if (plan === "address") {
    // The `address` plan is chosen only for an address `resolver`.
    return noContribution({ owner, resolver: options.resolver as Address })
  }

  // The shared resolver belongs to the signer: a name migrating to someone else cannot use it.
  if (plan === "owned" && !isAddressEqual(owner, signer)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "resolver",
        input: "owned",
        detail: "the signer's shared resolver is only for names the signer keeps"
      }),
      ...reader.context,
      ensName: name
    })
  }

  const copy = yield* recordsToCopy(context, inspection, config?.records)
  const records = copy.records
  const expectation = { owner, records }
  const part = (calls: ReadonlyArray<Plan.Call>): Part => ({
    kind: "records",
    name,
    depth: inspection.depth,
    calls
  })

  if (plan === "public-v2") {
    const resolver = v2.contracts.publicResolver
    const routed = yield* publicResolverCopy(context, inspection, { resolver, owner, records, delegated: false })

    return {
      parts: routed.parts,
      deploys: [],
      warnings: [...copy.warnings, ...routed.warnings],
      leftBehind: [],
      // Records left for another owner to write are not expected on the name.
      expectation: { ...expectation, resolver, records: routed.parts.length === 0 ? undefined : records }
    }
  }

  const setters = records === undefined
    ? []
    : yield* recordCalls(inspection.parts, records, { keying: "name" }, reader.context)

  if (plan === "owned") {
    const shared = yield* accountResolver(reader, v2, { account: sender, writers: writersOf(sender, signer, signer) })
    // Every name of the plan shares it: the first one deploys it.
    const first = context.inspections.find((each) =>
      each.status.status !== "migrated" && each.status.resolver.plan === "owned"
    )
    const deploys = shared.deploy !== undefined && first?.status.name === name

    return {
      parts: [
        ...(deploys && shared.deploy !== undefined ? [{ ...part([shared.deploy]), kind: "setup" as const }] : []),
        ...(setters.length === 0 ? [] : [part(recordWrites(shared.address, setters))])
      ],
      deploys: deploys ? [{ contract: "resolver", address: shared.address }] : [],
      warnings: [...copy.warnings, ...shared.warnings],
      leftBehind: [],
      expectation: { ...expectation, resolver: shared.address }
    }
  }

  // `new`: the records the deployment's `initialize` takes, and the rest in `records` steps.
  const writers = writersOf(sender, owner, signer)
  const manager = (config?.preserveManager ?? options.preserveManager) === true
    ? managerOf(inspection, signer)
    : null
  const [initial = [], ...later] = chunkByBytes(setters)
  const deployment = deployPermissionedResolver(v2, {
    deployer: sender,
    writers,
    grants: manager === null ? [] : [{ account: manager, roleBitmap: managerRecordRoles }],
    salt: migrationResolverSalt(inspection.node),
    records: initial
  })
  const resolver = deployment.address
  if (!(yield* hasCode(reader, resolver))) {
    return {
      parts: [
        { ...part([deployment.call]), kind: "setup" },
        ...(later.length === 0 ? [] : [part(recordWrites(resolver, later.flat()))])
      ],
      deploys: [{ contract: "resolver", address: resolver }],
      warnings: copy.warnings,
      leftBehind: [],
      expectation: { ...expectation, resolver }
    }
  }

  // An interrupted run deployed it (L25): it must still be a PermissionedResolver every writer holds every role on.
  const { implementation, holds } = yield* Effect.all({
    implementation: implementationOf(reader, resolver),
    holds: Effect.forEach(writers, (writer) =>
      readContractOrUndefined(reader, {
        address: resolver,
        abi: Abis.v2.permissionedResolver,
        functionName: "hasRootRoles",
        args: [Roles.enhancedAccessControl.allRoles, writer]
      }), { concurrency: "unbounded" })
  }, { concurrency: "unbounded" })
  const expected = implementation !== null && isAddressEqual(implementation, v2.implementations.permissionedResolver)
  if (!expected || !holds.every((held) => held === true)) {
    return yield* new MigrationError.MigrationError({
      reason: new MigrationError.NotEligible({
        name,
        blockers: ["resolver-conflict"],
        detail: `an earlier migration created its resolver ${resolver} for another owner or with other roles; `
          + "migrate it to that owner, or choose another `resolver`"
      }),
      ...reader.context,
      ensName: name,
      contract: resolver
    })
  }

  return {
    parts: setters.length === 0 ? [] : [part(recordWrites(resolver, setters))],
    deploys: [],
    warnings: copy.warnings,
    leftBehind: [],
    expectation: { ...expectation, resolver }
  }
})

/**
 * What is left of the resolver part for a name an interrupted run migrated. Only a locked `cannotSetResolver` name on
 * PublicResolverV2 has anything: its records, written after the transfer. The transfer cleared its ENSv1 resolver, so
 * they cannot be read back: the caller passes them as `records`. Without them a PublicResolverV2 that serves nothing
 * fails with `RecordsUnknown`, unless `allowEmptyResolver`.
 */
const resumeRecords = Effect.fnUntraced(function*(
  context: Context,
  inspection: Inspection,
  v2: Deployments.V2,
  given: Records.Changes | undefined
): Effect.fn.Return<Contribution, EnsforgeError.EnsforgeError> {
  const { reader, signer } = context
  const { state } = inspection.loaded
  const name = inspection.status.name
  const resolver = v2.contracts.publicResolver
  const expectation = { resolver: state.resolver }
  const onPublicResolver = has(inspection.fuses, "cannotSetResolver") && state.resolver !== null
    && isAddressEqual(state.resolver, resolver)
  // Every step after the transfer is the new owner's: for another owner nothing is left.
  if (!onPublicResolver || state.owner === null || !isAddressEqual(state.owner, signer)) {
    return noContribution(expectation)
  }

  const delegated = yield* isDelegated(context, resolver, state.owner, inspection.node)
  if (given === undefined) {
    const served = yield* readRecordCopy(reader, resolver, inspection.parts, {
      texts: ["avatar", "description", "url"],
      coinTypes: [BigInt(60)],
      contentHash: true,
      abi: false,
      interfaces: [],
      data: [],
      nameRecord: false,
      probe: false
    })
    if (Object.keys(served.changes).length > 0 || context.options.allowEmptyResolver === true) {
      // H12: an interrupted routed run copied the records but left the route's account their delegate.
      return delegated
        ? {
          ...noContribution(expectation),
          parts: [{
            kind: "undelegate",
            name,
            depth: inspection.depth,
            calls: [delegateCall(resolver, inspection.node, context.sender, false)],
            from: "signer"
          }]
        }
        : noContribution(expectation)
    }

    return yield* new MigrationError.MigrationError({
      reason: new MigrationError.RecordsUnknown({
        name,
        keys: [],
        detail: "they were not copied to PublicResolverV2, and the migration cleared its ENSv1 resolver; pass its "
          + "`records`, or `allowEmptyResolver` to finish without them"
      }),
      ...reader.context,
      ensName: name
    })
  }

  const routed = yield* publicResolverCopy(context, inspection, {
    resolver,
    owner: state.owner,
    records: given,
    delegated
  })

  return {
    parts: routed.parts,
    deploys: [],
    warnings: routed.warnings,
    leftBehind: [],
    expectation: { ...expectation, records: given }
  }
})
