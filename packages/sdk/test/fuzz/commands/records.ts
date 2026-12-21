import { Records, Resolver } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { describe, either, Index, refused, type Run, send, stable, succeeds } from "../model/command.ts"
import { burned, isOperator, pick, sameAddress, targetOf, targetsOf, v1Status, withV1, withV2 } from "../model/model.ts"
import { resyncV1 } from "../model/sync.ts"
import { actorOf, v2Unregistered } from "./names.ts"

/**
 * Sets a name's `url` text record.
 *
 * @internal
 */
export const SetText = Schema.Struct({ kind: Schema.Literal("setText"), name: Index, actor: Index, value: Index })

/**
 * Clears a name's resolver, or sets back the one it started with.
 *
 * @internal
 */
export const SetResolver = Schema.Struct({
  kind: Schema.Literal("setResolver"),
  name: Index,
  actor: Index,
  clear: Schema.Boolean
})

/**
 * @internal
 */
export const setText = Effect.fnUntraced(function*(run: Run, command: typeof SetText.Type) {
  const { model, world } = run
  const target = targetOf(model, world, pick(targetsOf(world), command.name))
  const actor = actorOf(world, command.actor)
  const url = `https://${command.value}.example`
  const expected = stable(model, (at) => {
    if (target.protocol === "v1") {
      const entry = at.v1[target.name]
      const status = v1Status(at, world.constants, target.name)
      if (entry === undefined || status === "expired") return refused("NAME_EXPIRED")
      if (entry.resolver === null) return refused("RESOLVER_NOT_FOUND")
      if (status === "grace") return either("NAME_EXPIRED", "NOT_OWNER", "NOT_APPROVED")

      return sameAddress(actor.address, entry.manager)
        ? succeeds
        : refused("NOT_OWNER", "NOT_APPROVED", "MISSING_ROLES")
    }
    const entry = at.v2[target.label]
    const unregistered = v2Unregistered(at, world, target.label)
    if (entry === undefined || unregistered !== undefined) return unregistered ?? refused("NAME_NOT_REGISTERED")
    if (entry.resolver === null) return refused("RESOLVER_NOT_FOUND")
    if (entry.urlWriters === null) return either("MISSING_ROLES", "NOT_OWNER", "NOT_APPROVED")

    return entry.urlWriters.some((writer) => sameAddress(writer, actor.address))
      ? succeeds
      : refused("MISSING_ROLES", "NOT_OWNER")
  })
  const options = { name: target.name, texts: { url } }

  const outcome = yield* send({
    ...run,
    actor: actor.name,
    label: describe("Records.set", options),
    write: Records.set(options),
    expected
  })
  if (!outcome.ok) return model

  if (target.protocol === "v1") return withV1(model, target.name, { ...target.entry, url })
  const entry = model.v2[target.label]

  return entry === undefined ? model : withV2(model, target.label, { ...entry, url })
})

/**
 * @internal
 */
export const setResolver = Effect.fnUntraced(function*(run: Run, command: typeof SetResolver.Type) {
  const { model, world } = run
  const target = targetOf(model, world, pick(targetsOf(world), command.name))
  const actor = actorOf(world, command.actor)
  const own = target.protocol === "v1" ? target.entry.ownResolver : model.v2[target.label]?.ownResolver
  const resolver = command.clear ? null : (own ?? null)
  const expected = stable(model, (at) => {
    if (target.protocol === "v1") {
      const entry = at.v1[target.name]
      const status = v1Status(at, world.constants, target.name)
      if (entry === undefined || status === "expired") return refused("NAME_EXPIRED")
      if (status === "grace") return either("NAME_EXPIRED", "NOT_OWNER", "NOT_APPROVED")
      // A burned fuse blocks everyone, so it may be reported before the account.
      if (burned(entry, "cannotSetResolver")) {
        return sameAddress(actor.address, entry.manager) ? refused("FUSE_BURNED") : refused("FUSE_BURNED", "NOT_OWNER")
      }

      return sameAddress(actor.address, entry.manager) ? succeeds : refused("NOT_OWNER", "NOT_APPROVED")
    }
    const entry = at.v2[target.label]
    const unregistered = v2Unregistered(at, world, target.label)
    if (entry === undefined || unregistered !== undefined) return unregistered ?? refused("NAME_NOT_REGISTERED")
    if (sameAddress(actor.address, entry.owner) || entry.delegates.some((who) => sameAddress(who, actor.address))) {
      return succeeds
    }

    // An operator's reach is the permission oracle's to check.
    return isOperator(at, entry.owner, actor.address)
      ? either("MISSING_ROLES", "NOT_OWNER")
      : refused("MISSING_ROLES", "NOT_OWNER")
  })
  const options = { name: target.name, resolver }

  const outcome = yield* send({
    ...run,
    actor: actor.name,
    label: describe("Resolver.set", options),
    write: Resolver.set(options),
    expected
  })
  if (!outcome.ok) return model

  if (target.protocol === "v1") {
    if (!("ok" in expected)) return yield* resyncV1(world, model, target.name)

    return withV1(model, target.name, { ...target.entry, resolver })
  }
  const entry = model.v2[target.label]

  return entry === undefined ? model : withV2(model, target.label, { ...entry, resolver })
})
