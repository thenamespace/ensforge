import { Fuses } from "@ensforge/contracts"
import { Wrapper } from "@ensforge/sdk/effect"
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
import { burned, type Model, pick, sameAddress, v1Status, withV1 } from "../model/model.ts"
import { readV1, resyncV1 } from "../model/sync.ts"
import type { World } from "../model/world.ts"
import { actorOf } from "./names.ts"

const ownerFuses = ["cannotUnwrap", "cannotTransfer", "cannotSetResolver", "cannotCreateSubdomain"] as const

/**
 * Wraps, unwraps or burns one owner-controlled fuse on an ENSv1 name.
 *
 * @internal
 */
export const WrapperCommand = Schema.Struct({
  kind: Schema.Literal("wrapper"),
  name: Index,
  actor: Index,
  action: Schema.Literals(["wrap", "unwrap", "burn"]),
  fuse: Index
})

type Action = (typeof WrapperCommand.Type)["action"]

const expectation = (
  model: Model,
  world: World,
  name: string,
  actor: Address,
  action: Action,
  fuse: (typeof ownerFuses)[number]
): Expectation =>
  stable(model, (at) => {
    const entry = at.v1[name]
    if (entry === undefined || entry.migrated) {
      return refused("UNSUPPORTED_PROTOCOL", "NAME_NOT_REGISTERED", "NAME_EXPIRED", "NAME_NOT_WRAPPED")
    }

    const status = v1Status(at, world.constants, name)
    if (status === "expired") return refused("NAME_EXPIRED")
    // In grace the name's expiry is checked first, and the NameWrapper still counts it as live.
    if (status === "grace") return either("*")
    if (action === "wrap") {
      if (entry.wrapped) return refused("NAME_WRAPPED")

      return sameAddress(actor, entry.registrant) ? succeeds : refused("NOT_OWNER", "NOT_APPROVED")
    }
    if (!entry.wrapped) return refused("NAME_NOT_WRAPPED")
    // Other owner fuses need `cannotUnwrap` burned first; the input is checked before the account.
    if (action === "burn" && fuse !== "cannotUnwrap" && !burned(entry, "cannotUnwrap")) {
      return refused("INVALID_FUSES", "INVALID_RECORD_VALUE")
    }

    // A burned fuse blocks everyone, so it may be reported before the account.
    const blocking = action === "unwrap" ? burned(entry, "cannotUnwrap") : burned(entry, "cannotBurnFuses")
    if (!sameAddress(actor, entry.manager)) {
      return blocking ? refused("FUSE_BURNED", "NOT_OWNER", "NOT_APPROVED") : refused("NOT_OWNER", "NOT_APPROVED")
    }

    return blocking ? refused("FUSE_BURNED") : succeeds
  })

/**
 * @internal
 */
export const wrapper = Effect.fnUntraced(function*(run: Run, command: typeof WrapperCommand.Type) {
  const { model, world } = run
  const name = pick(world.v1Names, command.name)
  const actor = actorOf(world, command.actor)
  const fuse = pick(ownerFuses, command.fuse)
  const expected = expectation(model, world, name, actor.address, command.action, fuse)
  const write = command.action === "wrap"
    ? { label: describe("Wrapper.wrap", { name }), write: Wrapper.wrap({ name }) }
    : command.action === "unwrap"
    ? { label: describe("Wrapper.unwrap", { name }), write: Wrapper.unwrap({ name }) }
    : { label: describe("Wrapper.setFuses", { name, fuses: [fuse] }), write: Wrapper.setFuses({ name, fuses: [fuse] }) }

  const outcome = yield* send({ ...run, actor: actor.name, ...write, expected })
  const entry = model.v1[name]
  if (!outcome.ok || entry === undefined) return model
  if (!("ok" in expected)) return yield* resyncV1(world, model, name)

  if (command.action === "burn") return withV1(model, name, { ...entry, fuses: entry.fuses | Fuses.nameWrapper[fuse] })

  // Wrapping sets the fuses the NameWrapper adds to a `.eth` name; unwrapping hands both tokens to the actor.
  const state = yield* readV1(world.l1, name)

  return withV1(model, name, {
    ...entry,
    wrapped: command.action === "wrap",
    manager: actor.address,
    registrant: command.action === "wrap" ? state.registrant : actor.address,
    fuses: state.fuses
  })
})
