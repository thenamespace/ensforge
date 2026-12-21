import { Name, Registration } from "@ensforge/sdk/effect"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { ChainClock } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { Address } from "viem"

import {
  describe,
  either,
  type Expectation,
  Index,
  refused,
  type Run,
  send,
  stable,
  succeeds
} from "../model/command.ts"
import {
  burned,
  isFree,
  isOperator,
  type Model,
  pick,
  sameAddress,
  targetOf,
  targetsOf,
  v1Status,
  v2Status,
  withV1,
  withV2
} from "../model/model.ts"
import { readAddr, readUrl, readUrlWriters, readV2, resyncV1 } from "../model/sync.ts"
import { actorNames, v2Labels, type World } from "../model/world.ts"

/**
 * Registers an ENSv2 `.eth` label for the actor, with or without a `url` record.
 *
 * @internal
 */
export const Register = Schema.Struct({
  kind: Schema.Literal("register"),
  name: Index,
  actor: Index,
  years: Schema.Literals([1, 2]),
  url: Schema.Boolean
})

/**
 * Renews an ENSv2 `.eth` label, paid by the actor.
 *
 * @internal
 */
export const Renew = Schema.Struct({
  kind: Schema.Literal("renew"),
  name: Index,
  actor: Index,
  years: Schema.Literals([1, 2])
})

/**
 * Transfers a name, over the ENSv2 labels then the ENSv1 names.
 *
 * @internal
 */
export const Transfer = Schema.Struct({ kind: Schema.Literal("transfer"), name: Index, actor: Index, to: Index })

/**
 * Moves time to just before, at or after a name's expiry or grace end, or by a day.
 *
 * @internal
 */
export const Wait = Schema.Struct({
  kind: Schema.Literal("wait"),
  name: Index,
  boundary: Schema.Literals(["expiry", "graceEnd", "day"]),
  offset: Schema.Literals([-1, 0, 1])
})

/**
 * The actor at `index`, by name and address.
 *
 * @internal
 */
export const actorOf = (world: World, index: number) => {
  const name = pick(actorNames, index)

  return { name, address: world.actors[name].address }
}

/**
 * The refusal of a write on an ENSv2 name that is not registered now, or `undefined` when it is.
 *
 * @internal
 */
export const v2Unregistered = (model: Model, world: World, label: string): Expectation | undefined => {
  const status = v2Status(model, world.constants, label)
  if (status === "registered") return undefined

  return refused("NAME_NOT_REGISTERED", "NAME_EXPIRED")
}

/**
 * @internal
 */
export const register = Effect.fnUntraced(function*(run: Run, command: typeof Register.Type) {
  const { model, world } = run
  const label = pick(v2Labels, command.name)
  const name = `${label}.eth`
  const actor = actorOf(world, command.actor)
  const url = command.url ? `https://${label}.example/${model.now}` : null
  const options = {
    names: name,
    duration: Registration.years(command.years),
    ...(url === null ? {} : { records: { texts: { url } } })
  }
  const expected = stable(
    model,
    (at) => isFree(v2Status(at, world.constants, label)) ? succeeds : refused("NAME_NOT_AVAILABLE")
  )

  const outcome = yield* send({
    ...run,
    actor: actor.name,
    label: describe("Registration.register", options),
    write: Registration.register(options),
    expected
  })
  if (!outcome.ok) return model

  // The chain picks the expiry and the resolver: the actor's shared resolver, which keeps the records it held for the
  // name before.
  const entry = yield* readV2(world.l1, label)

  return withV2(model, label, {
    owner: actor.address,
    expiry: entry.expiry,
    resolver: entry.resolver,
    ownResolver: entry.resolver,
    urlWriters: yield* readUrlWriters(world, entry.resolver),
    url: url ?? (yield* readUrl(world.l1, entry.resolver, name)),
    addr: yield* readAddr(world.l1, entry.resolver, name),
    delegates: [],
    sub: null,
    subregistryAdmin: null
  })
})

/**
 * @internal
 */
export const renew = Effect.fnUntraced(function*(run: Run, command: typeof Renew.Type) {
  const { model, world } = run
  const label = pick(v2Labels, command.name)
  const duration = Registration.years(command.years)
  const options = { names: `${label}.eth`, duration }
  const expected = stable(
    model,
    (at) => isFree(v2Status(at, world.constants, label)) ? refused("NAME_NOT_RENEWABLE", "NAME_EXPIRED") : succeeds
  )

  const outcome = yield* send({
    ...run,
    actor: actorOf(world, command.actor).name,
    label: describe("Registration.renew", options),
    write: Registration.renew(options),
    expected
  })
  const entry = model.v2[label]
  if (!outcome.ok || entry === undefined) return model

  return withV2(model, label, { ...entry, expiry: entry.expiry + duration })
})

const transferV2 = (model: Model, world: World, label: string, actor: Address, to: Address): Expectation =>
  stable(model, (at) => {
    const entry = at.v2[label]
    const unregistered = v2Unregistered(at, world, label)
    if (entry === undefined || unregistered !== undefined) return unregistered ?? refused("NAME_NOT_REGISTERED")
    // ensforge refuses a transfer to the holder itself before it checks the sender.
    if (sameAddress(to, entry.owner)) return refused("INVALID_ARGUMENT")
    if (!sameAddress(actor, entry.owner) && !isOperator(at, entry.owner, actor)) {
      return refused("MISSING_ROLES", "NOT_OWNER", "NOT_APPROVED")
    }

    return succeeds
  })

const transferV1 = (model: Model, world: World, name: string, actor: Address, to: Address): Expectation =>
  stable(model, (at) => {
    const entry = at.v1[name]
    if (entry === undefined) return refused("NAME_NOT_REGISTERED")

    const status = v1Status(at, world.constants, name)
    if (status === "expired") return refused("NAME_EXPIRED")
    if (status === "grace") return either("NAME_EXPIRED", "NOT_OWNER", "NOT_APPROVED", "INVALID_ARGUMENT")
    // ensforge refuses a transfer to the holder itself before it checks the sender.
    if (sameAddress(to, entry.manager) && (entry.wrapped || sameAddress(to, entry.registrant))) {
      return refused("INVALID_ARGUMENT")
    }
    if (entry.wrapped) {
      // A burned fuse blocks everyone, so it may be reported before the account.
      if (burned(entry, "cannotTransfer")) {
        return sameAddress(actor, entry.manager) ? refused("FUSE_BURNED") : refused("FUSE_BURNED", "NOT_OWNER")
      }

      return sameAddress(actor, entry.manager) ? succeeds : refused("NOT_OWNER", "NOT_APPROVED")
    }
    if (sameAddress(actor, entry.registrant)) return succeeds
    // The manager alone cannot move the registrar token.
    if (sameAddress(actor, entry.manager)) return either("NOT_OWNER", "NOT_APPROVED")

    return refused("NOT_OWNER", "NOT_APPROVED")
  })

/**
 * @internal
 */
export const transfer = Effect.fnUntraced(function*(run: Run, command: typeof Transfer.Type) {
  const { model, world } = run
  const target = targetOf(model, world, pick(targetsOf(world), command.name))
  const actor = actorOf(world, command.actor)
  const to = actorOf(world, command.to).address
  const expected = target.protocol === "v1"
    ? transferV1(model, world, target.name, actor.address, to)
    : transferV2(model, world, target.label, actor.address, to)
  const options = { name: target.name, to }

  const outcome = yield* send({
    ...run,
    actor: actor.name,
    label: describe("Name.transfer", options),
    write: Name.transfer(options),
    expected
  })
  if (!outcome.ok) return model

  if (target.protocol === "v1") {
    // Where the model does not decide, the chain's state is the outcome.
    if (!("ok" in expected)) return yield* resyncV1(world, model, target.name)

    const { entry } = target

    return withV1(
      model,
      target.name,
      entry.wrapped ? { ...entry, manager: to } : { ...entry, manager: to, registrant: to }
    )
  }
  const entry = model.v2[target.label]

  return entry === undefined ? model : withV2(model, target.label, { ...entry, owner: to })
})

/**
 * @internal
 */
export const wait = Effect.fnUntraced(function*(run: Run, command: typeof Wait.Type) {
  const { model, world } = run
  const target = targetOf(model, world, pick(targetsOf(world), command.name))
  const expiry = target.protocol === "v1" ? target.entry.expiry : model.v2[target.label]?.expiry
  const grace = target.protocol === "v1" ? world.constants.v1GracePeriod : world.constants.gracePeriod
  const boundary = command.boundary === "day" || expiry === undefined
    ? model.now + 86_400n
    : command.boundary === "expiry"
    ? expiry
    : expiry + grace
  const moment = boundary + BigInt(command.offset)
  // Time only moves forward: a boundary already passed becomes a day's wait.
  const timestamp = moment > model.now ? moment : model.now + 86_400n

  yield* ChainClock.warp(Mainnet, timestamp)

  return { ...model, now: timestamp }
})
