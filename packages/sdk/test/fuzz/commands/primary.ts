import { PrimaryName } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import type { Address } from "viem"

import { describe, Index, refused, type Run, send, stable, succeeds } from "../model/command.ts"
import {
  type Model,
  pick,
  type Primary as Records,
  sameAddress,
  targetOf,
  targetsOf,
  v1Resolves,
  v2Status
} from "../model/model.ts"
import type { World } from "../model/world.ts"
import { actorOf } from "./names.ts"

/**
 * Sets the actor's primary name, or clears it, for Ethereum, as the default, or both.
 *
 * @internal
 */
export const PrimaryCommand = Schema.Struct({
  kind: Schema.Literal("primary"),
  name: Index,
  actor: Index,
  clear: Schema.Boolean,
  coin: Schema.Literals(["eth", "default", "all"])
})

type Coin = (typeof PrimaryCommand.Type)["coin"]

// The reverse records after the command (see `Primary` in the model).
const nextRecords = (records: Records, coin: Coin, name: string | null): Records => {
  if (coin === "eth") return { ...records, eth: name }
  if (name === null) return coin === "all" ? { eth: null, fallback: "" } : { ...records, fallback: "" }

  // Setting the default with `all` clears Ethereum's own entry.
  return coin === "all" ? { eth: null, fallback: name } : { ...records, fallback: name }
}

/**
 * The address `name` resolves to for ETH in the model, `null` when it does not resolve.
 *
 * @internal
 */
export const forwardOf = (model: Model, world: World, name: string): Address | null => {
  const target = targetOf(model, world, name)
  if (target.protocol === "v1") {
    return v1Resolves(model, world.constants, name) && target.entry.resolver !== null ? target.entry.addr : null
  }

  const entry = model.v2[target.label]
  if (entry === undefined || v2Status(model, world.constants, target.label) !== "registered") return null

  return entry.resolver === null || !sameAddress(entry.resolver, entry.ownResolver) ? null : entry.addr
}

/**
 * @internal
 */
export const primary = Effect.fnUntraced(function*(run: Run, command: typeof PrimaryCommand.Type) {
  const { model, world } = run
  const name = command.clear ? null : pick(targetsOf(world), command.name)
  const actor = actorOf(world, command.actor)
  // The default name's check also accepts the name's default EVM address, which the model does not track: here the
  // precedence of the records is what the command exercises.
  const verify = command.coin === "eth"
  const expected = stable(
    model,
    (at) =>
      name === null || !verify || sameAddress(forwardOf(at, world, name), actor.address)
        ? succeeds
        : refused("PRIMARY_NAME_MISMATCH", "NAME_NOT_REGISTERED", "NAME_EXPIRED", "RESOLVER_NOT_FOUND")
  )
  const options = { name, coin: command.coin, verify }

  const outcome = yield* send({
    ...run,
    actor: actor.name,
    label: describe("PrimaryName.set", options),
    write: PrimaryName.set(options),
    expected
  })
  if (!outcome.ok) return model

  const records = model.primary[actor.address] ?? { eth: null, fallback: "" }

  return { ...model, primary: { ...model.primary, [actor.address]: nextRecords(records, command.coin, name) } }
})
