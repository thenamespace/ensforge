import { Name, PrimaryName, Records } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import { forwardOf } from "../commands/primary.ts"
import { SequenceFailure } from "../model/command.ts"
import { ethereumName, type Model, sameAddress, targetsOf, v1Resolves, v1Status, v2Status } from "../model/model.ts"
import { subLabel, v2Labels, type World } from "../model/world.ts"

const show = (value: unknown) => typeof value === "bigint" ? String(value) : JSON.stringify(value)

const mismatch = (name: string, field: string, actual: unknown, expected: unknown) =>
  new SequenceFailure({ message: `${name}: ensforge reads ${field} ${show(actual)}, the model ${show(expected)}` })

// `sub.<parent>`'s holder: none when the model has none, the model's while it is registered.
const checkSub = Effect.fnUntraced(function*(parent: string, sub: Address | null) {
  const name = `${subLabel}.${parent}`
  const state = yield* Name.get({ name })
  if (sub === null && state.owner !== null) return yield* mismatch(name, "owner", state.owner, null)
  if (sub !== null && state.status === "registered" && !sameAddress(state.owner, sub)) {
    return yield* mismatch(name, "owner", state.owner, sub)
  }
})

/**
 * ensforge's name, record and primary-name reads agree with the model.
 *
 * @internal
 */
export const readsMatchModel = Effect.fnUntraced(function*(world: World, model: Model) {
  const migrated = world.v1Names.filter((name) => model.v1[name]?.migrated === true)
  const labels = [...v2Labels, ...migrated.map((name) => name.slice(0, name.indexOf(".")))]

  for (const label of labels) {
    const name = `${label}.eth`
    const entry = model.v2[label]
    const status = v2Status(model, world.constants, label)
    const state = yield* Name.get({ name })
    if (state.status !== status) return yield* mismatch(name, "status", state.status, status)
    if (entry === undefined) continue

    const owner = status === "registered" ? entry.owner : null
    if (!sameAddress(state.owner, owner)) return yield* mismatch(name, "owner", state.owner, owner)
    if (state.expiry !== entry.expiry) return yield* mismatch(name, "expiry", state.expiry, entry.expiry)
    if (status !== "registered") continue
    if (!sameAddress(state.resolver, entry.resolver)) {
      return yield* mismatch(name, "resolver", state.resolver, entry.resolver)
    }

    const url = yield* Records.getText({ name, key: "url" })
    const expected = entry.resolver === null ? null : entry.url
    if (url !== expected) return yield* mismatch(name, "text url", url, expected)
    yield* checkSub(name, entry.sub)
  }

  for (const name of world.v1Names) {
    const entry = model.v1[name]
    if (entry === undefined || entry.migrated) continue

    const status = v1Status(model, world.constants, name)
    const state = yield* Name.get({ name })
    if (state.status !== status) return yield* mismatch(name, "status", state.status, status)
    if (state.wrapped !== entry.wrapped) return yield* mismatch(name, "wrapped", state.wrapped, entry.wrapped)
    if (status === "expired") continue

    // A registrar token has no holder once it expires, grace included; a wrapped token keeps its holder through grace.
    const owner = entry.wrapped ? entry.manager : status === "registered" ? entry.registrant : null
    if (!sameAddress(state.owner, owner)) return yield* mismatch(name, "owner", state.owner, owner)
    const manager = entry.wrapped ? null : entry.manager
    if (!sameAddress(state.manager, manager)) return yield* mismatch(name, "manager", state.manager, manager)
    if (!sameAddress(state.resolver, entry.resolver)) {
      return yield* mismatch(name, "resolver", state.resolver, entry.resolver)
    }
    if (!v1Resolves(model, world.constants, name)) continue

    const url = yield* Records.getText({ name, key: "url" })
    const expected = entry.resolver === null ? null : entry.url
    if (url !== expected) return yield* mismatch(name, "text url", url, expected)
    yield* checkSub(name, entry.sub)
  }

  // Readers show the Ethereum name only when it resolves back to the address. A name outside the model (one the
  // fixtures seeded) may expire unmodelled, so it is not checked.
  for (const [address, records] of Object.entries(model.primary) as Array<[Address, Model["primary"][Address]]>) {
    const primary = ethereumName(records)
    if (primary !== "" && !targetsOf(world).includes(primary)) continue

    const expected = primary !== "" && sameAddress(forwardOf(model, world, primary), address) ? primary : null
    const actual = yield* PrimaryName.get({ address })
    if (actual !== expected) return yield* mismatch(address, "primary name", actual, expected)
  }
})
