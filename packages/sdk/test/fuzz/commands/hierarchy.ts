import { Subname } from "@ensforge/sdk/effect"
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
  isOperator,
  type Model,
  pick,
  sameAddress,
  type Target,
  targetOf,
  targetsOf,
  v1Status,
  withV1,
  withV2
} from "../model/model.ts"
import { subLabel, type World } from "../model/world.ts"
import { actorOf, v2Unregistered } from "./names.ts"

/**
 * Creates or removes `sub.<name>`.
 *
 * @internal
 */
export const SubnameCommand = Schema.Struct({
  kind: Schema.Literal("subname"),
  name: Index,
  actor: Index,
  remove: Schema.Boolean
})

const expectation = (model: Model, world: World, target: Target, actor: Address, remove: boolean): Expectation =>
  stable(model, (at) => {
    if (target.protocol === "v1") {
      const entry = at.v1[target.name]
      const status = v1Status(at, world.constants, target.name)
      // Removing a child that does not exist may be reported before the parent's expiry.
      if (remove && entry?.sub === null && status === "expired") return refused("NAME_NOT_REGISTERED", "NAME_EXPIRED")
      if (entry === undefined || status === "expired") return refused("NAME_EXPIRED")
      if (status === "grace") return either("NAME_EXPIRED", "NAME_NOT_REGISTERED", "NOT_OWNER", "NOT_APPROVED")
      if (remove && entry.sub === null) return refused("NAME_NOT_REGISTERED")

      const manager = sameAddress(actor, entry.manager)
      if (!remove && burned(entry, "cannotCreateSubdomain")) {
        return manager ? refused("FUSE_BURNED") : refused("FUSE_BURNED", "NAME_NOT_AVAILABLE", "NOT_OWNER")
      }
      if (!manager) {
        // The child's own holder may or may not be let to remove it; a taken child is reported before the account.
        if (remove && entry.sub !== null && sameAddress(actor, entry.sub)) return either("NOT_OWNER", "NOT_APPROVED")

        return !remove && entry.sub !== null
          ? refused("NAME_NOT_AVAILABLE", "NOT_OWNER", "NOT_APPROVED")
          : refused("NOT_OWNER", "NOT_APPROVED")
      }

      return !remove && entry.sub !== null ? either("NAME_NOT_AVAILABLE") : succeeds
    }

    const entry = at.v2[target.label]
    const unregistered = v2Unregistered(at, world, target.label)
    if (entry === undefined || unregistered !== undefined) return unregistered ?? refused("NAME_NOT_REGISTERED")
    if (remove && entry.sub === null) return refused("NAME_NOT_REGISTERED", "NAME_EXPIRED")
    if (!remove && entry.sub !== null) return either("NAME_NOT_AVAILABLE", "MISSING_ROLES", "NOT_OWNER")
    // An operator's reach is the oracle's to check.
    if (isOperator(at, entry.owner, actor)) return either("MISSING_ROLES", "NOT_OWNER")

    // The subregistry's roles belong to whoever deployed it.
    const admin = entry.subregistryAdmin ?? entry.owner
    if (sameAddress(actor, entry.owner) && sameAddress(actor, admin)) return succeeds

    return sameAddress(actor, entry.owner) || sameAddress(actor, admin)
      ? either("MISSING_ROLES", "NOT_OWNER")
      : refused("MISSING_ROLES", "NOT_OWNER")
  })

/**
 * @internal
 */
export const subname = Effect.fnUntraced(function*(run: Run, command: typeof SubnameCommand.Type) {
  const { model, world } = run
  const target = targetOf(model, world, pick(targetsOf(world), command.name))
  const actor = actorOf(world, command.actor)
  const options = { name: `${subLabel}.${target.name}` }
  const expected = expectation(model, world, target, actor.address, command.remove)

  const outcome = command.remove
    ? yield* send({
      ...run,
      actor: actor.name,
      label: describe("Subname.remove", options),
      write: Subname.remove(options),
      expected
    })
    : yield* send({
      ...run,
      actor: actor.name,
      label: describe("Subname.create", options),
      write: Subname.create(options),
      expected
    })
  if (!outcome.ok) return model

  const sub = command.remove ? null : actor.address
  if (target.protocol === "v1") return withV1(model, target.name, { ...target.entry, sub })
  const entry = model.v2[target.label]

  return entry === undefined
    ? model
    : withV2(model, target.label, { ...entry, sub, subregistryAdmin: entry.subregistryAdmin ?? actor.address })
})
