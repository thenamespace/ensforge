import { Approval, Role } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { describe, either, Index, refused, type Run, send, stable, succeeds } from "../model/command.ts"
import { isOperator, pick, sameAddress, v2Status, withV2 } from "../model/model.ts"
import { v2Labels } from "../model/world.ts"
import { actorOf, v2Unregistered } from "./names.ts"

/**
 * Grants or revokes `setResolver` on an ENSv2 name's registry entry.
 *
 * @internal
 */
export const RoleCommand = Schema.Struct({
  kind: Schema.Literal("role"),
  name: Index,
  actor: Index,
  grantee: Index,
  grant: Schema.Boolean
})

/**
 * Approves or removes an operator for all of the actor's ETH registry names.
 *
 * @internal
 */
export const Operator = Schema.Struct({
  kind: Schema.Literal("operator"),
  actor: Index,
  operator: Index,
  approved: Schema.Boolean
})

/**
 * @internal
 */
export const role = Effect.fnUntraced(function*(run: Run, command: typeof RoleCommand.Type) {
  const { model, world } = run
  const label = pick(v2Labels, command.name)
  const actor = actorOf(world, command.actor)
  const grantee = actorOf(world, command.grantee).address
  const entry = model.v2[label]
  // The owner's own roles are not part of the model.
  if (entry !== undefined && sameAddress(grantee, entry.owner)) return model

  const expected = stable(model, (at) => {
    const current = at.v2[label]
    if (current === undefined || v2Unregistered(at, world, label) !== undefined) {
      return either("NAME_NOT_REGISTERED", "NAME_EXPIRED", "CANNOT_GRANT_ROLES", "MISSING_ROLES")
    }
    if (sameAddress(actor.address, current.owner)) return succeeds

    // An operator's reach is the permission oracle's to check.
    return isOperator(at, current.owner, actor.address)
      ? either("CANNOT_GRANT_ROLES", "MISSING_ROLES", "NOT_OWNER")
      : refused("CANNOT_GRANT_ROLES", "MISSING_ROLES", "NOT_OWNER")
  })
  const scope = { roles: ["setResolver"], target: "registry", name: `${label}.eth` } as const

  const outcome = command.grant
    ? yield* send({
      ...run,
      actor: actor.name,
      label: describe("Role.grant", { ...scope, grantee }),
      write: Role.grant({ ...scope, grantee }),
      expected
    })
    : yield* send({
      ...run,
      actor: actor.name,
      label: describe("Role.revoke", { ...scope, holder: grantee }),
      write: Role.revoke({ ...scope, holder: grantee }),
      expected
    })
  if (!outcome.ok || entry === undefined || v2Status(model, world.constants, label) !== "registered") return model

  const others = entry.delegates.filter((delegate) => !sameAddress(delegate, grantee))

  return withV2(model, label, { ...entry, delegates: command.grant ? [...others, grantee] : others })
})

/**
 * @internal
 */
export const operator = Effect.fnUntraced(function*(run: Run, command: typeof Operator.Type) {
  const { model, world } = run
  const actor = actorOf(world, command.actor)
  const approved = actorOf(world, command.operator).address
  if (sameAddress(approved, actor.address)) return model

  const options = { operator: approved, approved: command.approved, contract: world.l1.ensV2.ethRegistry.address }
  const outcome = yield* send({
    ...run,
    actor: actor.name,
    label: describe("Approval.setOperator", options),
    write: Approval.setOperator(options),
    expected: succeeds
  })
  if (!outcome.ok) return model

  const others = (model.operators[actor.address] ?? []).filter((address) => !sameAddress(address, approved))

  return {
    ...model,
    operators: { ...model.operators, [actor.address]: command.approved ? [...others, approved] : others }
  }
})
