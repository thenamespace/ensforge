import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { type Address, isAddressEqual, maxUint64, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Subname from "../../Subname.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { nonZero, requireAddress } from "../address.ts"
import { load, loadEntry, requireCurrentRegistry } from "../name/load.ts"
import { awaitsMigration } from "../name/state.ts"
import { requireRegistered } from "../name/write.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { make as makePlan } from "../plan/plan.ts"
import { roleBitmapOf } from "../role/bitmap.ts"
import type { Reader } from "../rpc/reader.ts"
import { requireExpiry } from "../wrapper/expiry.ts"
import * as Fuses from "../wrapper/fuses.ts"
import { make as makeWrite } from "../write/write.ts"
import { type Subject, subnameReader, v1Facts } from "./load.ts"
import { chooseResolver, recordsCall } from "./resolverChoice.ts"
import { readChanges, requireRouteKeepsOwner, v2Update } from "./updatePlan.ts"
import { v1CreateSteps } from "./v1Create.ts"
import { updateRoute } from "./v1Update.ts"
import { v2CreateSteps } from "./v2Create.ts"

const operation = "Subname.create"

// D9.5: a migrated parent's WrapperRegistry refuses a subname it counts as migratable (`NameRequiresMigration`).
const requireMigratable = (reader: Reader, { child }: Subject) => {
  const wrapper = child.data.v1?.wrapper
  if (wrapper === undefined || !awaitsMigration(child.data, reader.ens.deployment)) return Effect.void

  const until = new Date(Number(wrapper.expiry) * 1000).toISOString()

  return Effect.fail(
    new NameError.NameError({
      reason: new NameError.NameRequiresMigration({
        detail: nonZero(wrapper.owner) === null
          ? `the NameWrapper records the subname as emancipated until ${until}; create it after that`
          : `its holder migrates it, or it can be created after its NameWrapper expiry, ${until}`
      }),
      ...reader.context
    })
  )
}

// C4 and C5: an upsert of an existing subname changes only what it is given.
const upsertSteps = Effect.fnUntraced(function*(
  reader: Reader,
  subject: Subject,
  options: Subname.create.Options,
  accounts: { readonly sender: Address; readonly signer: Address }
): Effect.fn.Return<
  { readonly steps: ReadonlyArray<Plan.Step>; readonly warnings: ReadonlyArray<Plan.Warning> },
  EnsforgeError.EnsforgeError
> {
  const { child } = subject
  const { owner } = yield* readChanges(reader, child, { owner: options.owner })
  const resolver = yield* chooseResolver(reader, subject, options, {
    owner: owner ?? accounts.sender,
    sender: accounts.sender,
    signer: accounts.signer,
    exists: true
  })
  const changedResolver = options.resolver === undefined || nonZero(resolver.address) === child.state.resolver
    ? undefined
    : resolver.address
  const fuses = options.fuses === undefined ? undefined : yield* Effect.fromResult(Fuses.encode(options.fuses))
  const changes = { owner, resolver: changedResolver, expiry: options.expiry, fuses }
  const records = options.records === undefined
    ? []
    : [{
      id: "records",
      description: "Set records",
      calls: [yield* recordsCall(reader, resolver.address, child.data.parts, options.records)]
    }]

  if (child.state.protocol === "v2") {
    if (options.roles !== undefined || options.emancipate !== undefined) {
      return yield* new NameError.NameError({
        reason: new NameError.UnsupportedProtocol({
          operation: options.roles === undefined ? "emancipate" : "roles",
          detail: "an existing ENSv2 subname keeps its roles and registry; change roles with the Role writes"
        }),
        ...reader.context
      })
    }

    const calls = yield* v2Update(reader, child, accounts.sender, changes)

    return {
      steps: [...(calls.length === 0 ? [] : [{ id: "update", description: "Update subname", calls }]), ...records],
      warnings: []
    }
  }
  if (options.roles !== undefined || options.emancipate !== undefined) {
    return yield* new NameError.NameError({
      reason: new NameError.UnsupportedProtocol({ operation: "roles", detail: "roles are ENSv2's" }),
      ...reader.context
    })
  }
  if (owner === undefined && changedResolver === undefined && options.expiry === undefined && fuses === undefined) {
    return { steps: records, warnings: [] }
  }

  const facts = yield* v1Facts(reader, subject, accounts.sender, { ...reader.context, account: accounts.sender })
  if (facts === undefined) return { steps: records, warnings: [] }

  const route = yield* Effect.fromResult(updateRoute(facts, changes))
  yield* requireRouteKeepsOwner(reader, child, changes, route.id)
  const update = { id: "update", description: "Update subname", calls: route.calls }
  // The resolver takes records from the subname's holder: a sender giving it away writes them while it still is.
  const holder = facts.held === "U" ? facts.current.registryOwner : facts.current.wrapperOwner
  const givesAway = owner !== undefined && !isAddressEqual(owner, accounts.sender)
    && (isAddressEqual(holder, accounts.sender) || route.id === "U7" || route.id === "U8")

  return { steps: givesAway ? [...records, update] : [update, ...records], warnings: route.warnings }
})

/** @internal */
export const create = (options: Subname.create.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "registry",
    explain: [permissionExplainer(options.name.slice(options.name.indexOf(".") + 1), ["manageSubnames"])],
    plan: Effect.fnUntraced(function*(context) {
      const { parts, reader } = yield* Effect.fromResult(subnameReader(context.reader, options.name, operation))
      if (parts.child.encodedLabel) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidName({ input: options.name, detail: "a subname is created with its label" }),
          ...reader.context
        })
      }
      if (options.expiry !== undefined) yield* Effect.fromResult(requireExpiry(options.expiry, reader.context))
      const signer = context.account
      if (signer === undefined) {
        return yield* new WalletError.WalletError({
          reason: new WalletError.AccountNotFound({ detail: "the subname's contracts depend on the account" }),
          ...reader.context
        })
      }

      const sender = (yield* context.sender) ?? signer
      // The registry this one creates the child in may be one an earlier write of the same send gives the parent.
      const subject: Subject = yield* Effect.all({
        child: loadEntry(reader, parts.child),
        parent: load(reader, parts.parent)
      }, { concurrency: "unbounded" })
      const { child, parent } = subject
      const touches = { names: [parts.child.name], addresses: [] }

      // A parent ENS's registries do not hold may be an L2 namespace's, which creates the subname on its L2.
      if (parent.kind === "available") {
        const { createSubnamePlan } = yield* Effect.promise(() => import("../namespace/l2Subname.ts"))
        const l2 = yield* createSubnamePlan(context, reader, parts.child, options)
        if (l2 !== null) return l2
      }
      yield* requireRegistered(reader, parent)

      const exists = child.state.status === "registered"
      if (exists && options.upsert !== true) {
        return yield* new NameError.NameError({
          reason: new NameError.NameNotAvailable({ detail: "the subname exists; pass `upsert: true` to update it" }),
          ...reader.context
        })
      }
      if (exists) {
        yield* requireCurrentRegistry(reader, child)
        const upsert = yield* upsertSteps(reader, subject, options, { sender, signer })

        return makePlan({
          operation,
          chainId: reader.chainId,
          account: signer,
          steps: upsert.steps,
          warnings: upsert.warnings,
          touches
        })
      }
      yield* requireMigratable(reader, subject)
      if (!child.state.available) {
        return yield* new NameError.NameError({ reason: new NameError.NameNotAvailable({}), ...reader.context })
      }

      if (nonZero(child.planned.owner) !== null) {
        return yield* new NameError.NameError({
          reason: new NameError.NameNotAvailable({ detail: "an earlier write of the same send creates it" }),
          ...reader.context
        })
      }

      const owner = options.owner === undefined
        ? signer
        : yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context))
      if (isAddressEqual(owner, zeroAddress)) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidAddress({ input: owner, detail: "a subname needs an owner" }),
          ...reader.context
        })
      }
      if (options.expiry !== undefined && options.expiry <= child.data.now) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidExpiry({ detail: "the expiry has passed" }),
          ...reader.context
        })
      }
      const fuses = yield* Effect.fromResult(Fuses.encode(options.fuses ?? []))
      const resolver = yield* chooseResolver(reader, subject, options, { owner, sender, signer, exists: false })

      if (parent.state.protocol === "v2") {
        if (fuses !== 0) {
          return yield* new NameError.NameError({
            reason: new NameError.UnsupportedProtocol({ operation: "fuses", detail: "fuses are the NameWrapper's" }),
            ...reader.context
          })
        }

        const created = yield* v2CreateSteps(reader, subject, {
          owner,
          sender,
          resolver,
          records: options.records,
          roleBitmap: yield* (options.roles === undefined
            ? Effect.succeed(Roles.registryBitmaps.registration)
            : Effect.fromResult(roleBitmapOf(options.roles, "registry", reader.context))),
          expiry: options.expiry ?? maxUint64,
          emancipate: options.emancipate === true
        })

        return makePlan({ operation, chainId: reader.chainId, account: signer, ...created, touches })
      }

      if (options.roles !== undefined || options.emancipate !== undefined) {
        return yield* new NameError.NameError({
          reason: new NameError.UnsupportedProtocol({
            operation: options.roles === undefined ? "emancipate" : "roles",
            detail: "roles and emancipated registries are ENSv2's; emancipate an ENSv1 subname with fuses"
          }),
          ...reader.context
        })
      }

      const steps = yield* v1CreateSteps(reader, subject, {
        owner,
        sender,
        signer,
        resolver,
        records: options.records,
        fuses,
        expiry: options.expiry
      })

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: signer,
        steps,
        deploys: resolver.deploy === undefined ? [] : [{ contract: "resolver", address: resolver.address }],
        touches
      })
    }),
    value: () => undefined
  })
