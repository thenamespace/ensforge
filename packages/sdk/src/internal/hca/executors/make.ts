import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"

import type * as Ensforge from "../../../Ensforge.ts"
import type * as EnsforgeError from "../../../EnsforgeError.ts"
import * as HcaError from "../../../HcaError.ts"
import type * as HcaExecutor from "../../../HcaExecutor.ts"
import type * as Plan from "../../../Plan.ts"
import type * as Write from "../../../Write.ts"
import { isEnsforgeError } from "../../errors/ensforgeError.ts"

// The public interface declares the same key (`HcaExecutor.ts`).
const TypeId = "~@ensforge/sdk/HcaExecutor" as const

/**
 * An executor's members, each an Effect with the executor's own errors. `ens` is the client the write runs on: the
 * Effect API provides it as the `Ensforge` service.
 *
 * @internal
 */
export interface Members<E> {
  readonly send?:
    | ((
      request: HcaExecutor.HcaExecutor.Request,
      context: Write.Write.Via.Context,
      ens: Ensforge.Ensforge
    ) => Effect.Effect<string, E>)
    | undefined
  readonly status?:
    | ((
      reference: string,
      context: Write.Write.Via.Context,
      ens: Ensforge.Ensforge
    ) => Effect.Effect<Write.Write.Via.Status, E>)
    | undefined
  readonly quote?:
    | ((
      request: HcaExecutor.HcaExecutor.Request,
      context: Write.Write.Via.Context,
      ens: Ensforge.Ensforge
    ) => Effect.Effect<ReadonlyArray<Plan.Fee>, E>)
    | undefined
  readonly quoteRefund?:
    | ((
      request: HcaExecutor.HcaExecutor.Request,
      context: Write.Write.Via.Context,
      ens: Ensforge.Ensforge
    ) => Effect.Effect<HcaExecutor.HcaExecutor.QuotedRefund | undefined, E>)
    | undefined
}

// The route is untyped in an executor's errors: `E` lives on the public `HcaExecutor<E>` and `Hca.route` only.
const members = new WeakMap<HcaExecutor.HcaExecutor<unknown>, Members<EnsforgeError.EnsforgeError>>()

const Proto = {
  ...Pipeable.Prototype,
  ...Inspectable.BaseProto,
  [TypeId]: { _E: (e: unknown) => e },
  toJSON(this: HcaExecutor.HcaExecutor<unknown>) {
    return { _id: "HcaExecutor", id: this.id, capabilities: this.capabilities }
  }
}

/** @internal */
export const isHcaExecutor = (u: unknown): u is HcaExecutor.HcaExecutor<unknown> => Predicate.hasProperty(u, TypeId)

/** @internal */
export const make = <E>(
  options: { readonly id: string; readonly capabilities: HcaExecutor.HcaExecutor.Capabilities } & Members<E>
): HcaExecutor.HcaExecutor<E> => {
  const self = Object.create(Proto)
  self.id = options.id
  self.capabilities = { ...options.capabilities }
  const { send, status, quote, quoteRefund } = options
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- see `members`: the route does not track `E`
  members.set(self, { send, status, quote, quoteRefund } as unknown as Members<EnsforgeError.EnsforgeError>)

  return self
}

/**
 * The members of an executor. Every executor comes from `make`, which registers it.
 *
 * @internal
 */
export const membersOf = (executor: HcaExecutor.HcaExecutor<unknown>): Members<EnsforgeError.EnsforgeError> => {
  const found = members.get(executor)
  if (found === undefined) throw new Error("ensforge: the executor was not made by HcaExecutor.make")

  return found
}

/**
 * An executor whose members return Promises. A rejection that is an ensforge error passes through; anything else
 * becomes `HcaError` `HcaExecutionFailed`, with the rejection as its cause.
 *
 * @internal
 */
export const fromPromise = (options: {
  readonly id: string
  readonly capabilities: HcaExecutor.HcaExecutor.Capabilities
  readonly send?:
    | ((request: HcaExecutor.HcaExecutor.Request, context: Write.Write.Via.Context) => Promise<string>)
    | undefined
  readonly status?:
    | ((reference: string, context: Write.Write.Via.Context) => Promise<Write.Write.Via.Status>)
    | undefined
  readonly quote?:
    | ((request: HcaExecutor.HcaExecutor.Request, context: Write.Write.Via.Context) => Promise<ReadonlyArray<Plan.Fee>>)
    | undefined
  readonly quoteRefund?:
    | ((
      request: HcaExecutor.HcaExecutor.Request,
      context: Write.Write.Via.Context
    ) => Promise<HcaExecutor.HcaExecutor.QuotedRefund | undefined>)
    | undefined
}): HcaExecutor.HcaExecutor<HcaError.HcaError> => {
  const attempt = <A>(f: () => Promise<A>, chainId: number): Effect.Effect<A, HcaError.HcaError> =>
    Effect.tryPromise({
      try: f,
      catch: (cause) =>
        // An ensforge error keeps its own family; `HcaError` names only this family in the type.
        // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the route is untyped in executor errors
        (isEnsforgeError(cause) ? cause : new HcaError.HcaError({
          reason: new HcaError.HcaExecutionFailed({ executor: options.id, detail: "the executor rejected", cause }),
          chainId
        })) as HcaError.HcaError
    })
  const { send, status, quote, quoteRefund } = options

  return make<HcaError.HcaError>({
    id: options.id,
    capabilities: options.capabilities,
    send: send && ((request, context) => attempt(() => send(request, context), context.chainId)),
    status: status && ((reference, context) => attempt(() => status(reference, context), context.chainId)),
    quote: quote && ((request, context) => attempt(() => quote(request, context), context.chainId)),
    quoteRefund: quoteRefund && ((request, context) => attempt(() => quoteRefund(request, context), context.chainId))
  })
}
