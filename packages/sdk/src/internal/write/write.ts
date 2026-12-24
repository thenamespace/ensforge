import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type { Address, TransactionReceipt } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Write from "../../Write.ts"
import type { ContractKind } from "../errors/revertMap.ts"
import type { Reader } from "../rpc/reader.ts"
import type { Explainer } from "./explain.ts"

// The public interface declares the same key (`Write.ts`).
const TypeId = "~@ensforge/sdk/Write" as const

/**
 * What a planner knows when it builds a write's plan.
 *
 * @internal
 */
export interface PlanContext {
  readonly ens: Ensforge.Ensforge
  /** The signer the plan is prepared for, when one is known. */
  readonly account: Address | undefined
  /**
   * The account the plan's calls run as (`msg.sender`): the route's (`Write.via` with `sender`), else `account`. Read
   * only when a planner asks, and once per send.
   */
  readonly sender: Effect.Effect<Address | undefined, EnsforgeError.EnsforgeError>
  /** Whether a route sends the plan's steps: steps the signer must send itself need `from: "signer"`. */
  readonly routed: boolean
  /**
   * The plans of the writes before this one in the same send, in order. They land first, so what they change is what
   * this write runs against, though `reader` does not see it yet.
   */
  readonly earlier: ReadonlyArray<Plan.Plan>
  /** Reads on the ENS chain at its latest block, with the write's operation as context. `on(reader, id)` for others. */
  readonly reader: Reader
}

/**
 * What a write's `confirmed` reads once its plan is sent.
 *
 * @internal
 */
export interface Confirmed<A> {
  /** The write's own plan, before a merge or a route rewrote it. */
  readonly plan: Plan.Plan
  /** What `value` returned for it. */
  readonly value: A
  /** The receipt of every transaction the send made, in order. */
  readonly receipts: ReadonlyArray<TransactionReceipt>
  /** Reads on the plan's chain at its latest block. */
  readonly reader: Reader
}

/**
 * How a write becomes a plan, and what it returns once sent.
 *
 * @internal
 */
export interface Definition<A, E extends EnsforgeError.EnsforgeError> {
  readonly operation: string
  /** The options the public constructor took, which `Write.key` names the write by; `undefined` when it takes none. */
  readonly options: unknown
  readonly plan: (context: PlanContext) => Effect.Effect<Plan.Plan, E>
  /** What the write returns beyond hashes, read from its own plan. */
  readonly value: (plan: Plan.Plan) => A
  /**
   * What the write returns once sent, when only the receipts or the state after them know it, such as a registered
   * name's token id. `value` gives what is known before; a resumed send returns nothing.
   */
  readonly confirmed?: ((input: Confirmed<A>) => Effect.Effect<A, EnsforgeError.EnsforgeError>) | undefined
  /**
   * Explains a revert of the write's plan, in simulation or when sent, before the generic explanations: tried in
   * order, the first `Some` wins (`internal/write/explain.ts`).
   */
  readonly explain?: ReadonlyArray<Explainer<E>> | undefined
  /** The kind of contract the plan's calls go to: names missing roles, and refuses resolvers that write off-chain. */
  readonly contractKind?: ContractKind | undefined
  /** Lets a route (`via`) send the plan on another chain than the client's (L2 primary names). */
  readonly routesOnOtherChains?: boolean | undefined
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
  // `confirmed` takes the value it returns, so the definition is invariant in `A`; the pipeline keeps the pair.
  definitions.set(self, definition as unknown as Definition<unknown, EnsforgeError.EnsforgeError>)

  return self
}

/**
 * A write whose definition loads on its first plan, so building it pulls in none of its planner: an app that never
 * sends it never downloads it. The engine reads every other field of a definition only after `plan`.
 * @internal
 */
export const lazy = <A, E extends EnsforgeError.EnsforgeError>(
  operation: string,
  options: unknown,
  load: () => Promise<Write.Write<A, E>>
): Write.Write<A, E> => {
  let loaded: Definition<A, E> | undefined

  return make<A, E>({
    operation,
    options,
    plan: (context) =>
      Effect.flatMap(Effect.promise(load), (write) => {
        loaded = definitionOf(write) as unknown as Definition<A, E>

        return loaded.plan(context)
      }),
    value: (plan) => (loaded as Definition<A, E>).value(plan),
    get confirmed() {
      return loaded?.confirmed
    },
    get explain() {
      return loaded?.explain
    },
    get contractKind() {
      return loaded?.contractKind
    },
    get routesOnOtherChains() {
      return loaded?.routesOnOtherChains
    }
  })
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
