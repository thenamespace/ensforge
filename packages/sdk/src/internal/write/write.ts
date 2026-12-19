import type * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type { Address } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Write from "../../Write.ts"

// The public interface declares the same key (`Write.ts`).
const TypeId = "~@ensforge/sdk/Write" as const

/**
 * What a planner knows when it builds a write's plan.
 *
 * @internal
 */
export interface PlanContext {
  readonly ens: Ensforge.Ensforge
  /** The account the plan is prepared for, when one is known. */
  readonly account: Address | undefined
}

/**
 * How a write becomes a plan, and what it returns once sent.
 *
 * @internal
 */
export interface Definition<A, E extends EnsforgeError.EnsforgeError> {
  readonly operation: string
  readonly plan: (context: PlanContext) => Effect.Effect<Plan.Plan, E>
  /** What the write returns beyond hashes, read from its own plan. */
  readonly value: (plan: Plan.Plan) => A
}

const definitions = new WeakMap<Write.Write.Any, Definition<unknown, EnsforgeError.EnsforgeError>>()

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: { _A: (a: unknown) => a, _E: (e: unknown) => e },
  toJSON(this: Write.Write.Any) {
    return { _id: "Write", operation: this.operation }
  }
}

/** @internal */
export const isWrite = (u: unknown): u is Write.Write.Any => Predicate.hasProperty(u, TypeId)

/** @internal */
export const make = <A, E extends EnsforgeError.EnsforgeError>(definition: Definition<A, E>): Write.Write<A, E> => {
  const self = Object.create(Proto)
  self.operation = definition.operation
  definitions.set(self, definition)

  return self
}

/**
 * The definition of a write. Every `Write` value comes from `make`, which registers it.
 *
 * @internal
 */
export const definitionOf = (write: Write.Write.Any): Definition<unknown, EnsforgeError.EnsforgeError> => {
  const definition = definitions.get(write)
  if (definition === undefined) throw new Error("ensforge: the write was not made by ensforge")

  return definition
}
