import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import type { Address, Hex } from "viem"

import * as ChainError from "../../ChainError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import type * as Write from "../../Write.ts"
import { clientOf, stateOf } from "../ensforge/ensforge.ts"
import { isEnsforgeError } from "../errors/ensforgeError.ts"

// The public interface declares the same key (`Write.ts`).
const TypeId = "~@ensforge/sdk/Write/Via" as const

/**
 * A route's members, each an Effect with the route's own errors. `ens` is the client the write runs on: the Effect
 * API provides it as the `Ensforge` service.
 *
 * @internal
 */
export interface Route<E> {
  readonly id: string
  readonly sender?:
    | ((context: Write.Write.Via.Context, ens: Ensforge.Ensforge) => Effect.Effect<Address, E>)
    | undefined
  readonly prepare?:
    | ((plan: Plan.Plan, context: Write.Write.Via.Context, ens: Ensforge.Ensforge) => Effect.Effect<Plan.Plan, E>)
    | undefined
  readonly send?:
    | ((step: Plan.Step, context: Write.Write.Via.Context, ens: Ensforge.Ensforge) => Effect.Effect<string, E>)
    | undefined
  readonly status?:
    | ((
      reference: string,
      context: Write.Write.Via.Context,
      ens: Ensforge.Ensforge
    ) => Effect.Effect<Write.Write.Via.Status, E>)
    | undefined
}

// The pipeline is untyped in a route's errors: `E` lives on the public `Via<E>` and `Write.send`'s signature only.
const routes = new WeakMap<Write.Write.Via<unknown>, Route<EnsforgeError.EnsforgeError>>()

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: { _E: (e: unknown) => e },
  toJSON(this: Write.Write.Via<unknown>) {
    return { _id: "Write.Via", id: this.id }
  }
}

/** @internal */
export const isVia = (u: unknown): u is Write.Write.Via<unknown> => Predicate.hasProperty(u, TypeId)

/** @internal */
export const make = <E>(route: Route<E>): Write.Write.Via<E> => {
  const self = Object.create(Proto)
  self.id = route.id
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see `routes`: the pipeline does not track `E`
  routes.set(self, route as unknown as Route<EnsforgeError.EnsforgeError>)

  return self
}

/**
 * The members of a route. Every `Via` value comes from `make`, which registers it.
 *
 * @internal
 */
export const routeOf = (via: Write.Write.Via<unknown>): Route<EnsforgeError.EnsforgeError> => {
  const route = routes.get(via)
  if (route === undefined) throw new Error("ensforge: the route was not made by Write.via")

  return route
}

/**
 * A route whose members return Promises. A rejection that is an ensforge error passes through; anything else becomes
 * `PlanError` `RouteFailed`, with the rejection as its cause.
 *
 * @internal
 */
export const fromPromise = (options: {
  readonly id: string
  readonly sender?: ((context: Write.Write.Via.Context) => Promise<Address>) | undefined
  readonly prepare?: ((plan: Plan.Plan, context: Write.Write.Via.Context) => Promise<Plan.Plan>) | undefined
  readonly send?: ((step: Plan.Step, context: Write.Write.Via.Context) => Promise<string>) | undefined
  readonly status?:
    | ((reference: string, context: Write.Write.Via.Context) => Promise<Write.Write.Via.Status>)
    | undefined
}): Write.Write.Via<EnsforgeError.EnsforgeError> => {
  const attempt = <A>(f: () => Promise<A>, chainId: number): Effect.Effect<A, EnsforgeError.EnsforgeError> =>
    Effect.tryPromise({
      try: f,
      catch: (cause) =>
        isEnsforgeError(cause)
          ? cause
          : new PlanError.PlanError({ reason: new PlanError.RouteFailed({ via: options.id, cause }), chainId })
    })
  const { sender, prepare, send, status } = options

  return make<EnsforgeError.EnsforgeError>({
    id: options.id,
    sender: sender && ((context) => attempt(() => sender(context), context.chainId)),
    prepare: prepare && ((plan, context) => attempt(() => prepare(plan, context), context.chainId)),
    send: send && ((step, context) => attempt(() => send(step, context), context.chainId)),
    status: status && ((reference, context) => attempt(() => status(reference, context), context.chainId))
  })
}

/**
 * What a route sees of a write on `chainId`: the chain's read client, the signer, and its wallet when there is one.
 *
 * @internal
 */
export const context = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  chainId: number,
  account: Address | undefined
): Effect.fn.Return<Write.Write.Via.Context, EnsforgeError.EnsforgeError> {
  const publicClient = yield* Effect.fromResult(clientOf(ens, chainId))
  const walletClient = yield* stateOf(ens).walletOn(chainId)

  return { chainId, account, publicClient, walletClient }
})

/**
 * Follows a step a route sent, by the reference it returned, until it lands: its transactions, or `undefined` when it
 * failed before landing and can be sent again. A failure with transactions fails as `TransactionReverted`. A route
 * without `status` is trusted to have landed the step when `send` returned, with no hashes to show.
 *
 * @internal
 */
export const follow = Effect.fnUntraced(function*(
  via: Write.Write.Via<unknown>,
  context: Write.Write.Via.Context,
  ens: Ensforge.Ensforge,
  reference: string
): Effect.fn.Return<ReadonlyArray<Hex> | undefined, EnsforgeError.EnsforgeError> {
  const { status } = routeOf(via)
  if (status === undefined) return []

  for (;;) {
    const outcome = yield* status(reference, context, ens)
    if (outcome.status === "success") return outcome.hashes
    if (outcome.status === "failed") {
      const hash = outcome.hashes?.at(-1)
      if (hash === undefined) return undefined

      return yield* new ChainError.ChainError({
        reason: new ChainError.TransactionReverted({ hash, detail: `the ${via.id} route says: ${outcome.reason}` }),
        chainId: context.chainId
      })
    }

    yield* Effect.sleep(Duration.millis(context.publicClient.pollingInterval))
  }
})
