import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import { type Account, type Address, createClient, custom, type Hex, isAddressEqual } from "viem"

import * as ChainError from "../../ChainError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"
import type * as Write from "../../Write.ts"
import { clientOf, stateOf } from "../ensforge/ensforge.ts"
import { addressOf, isLocalAccount, type WalletClient } from "../ensforge/wallet.ts"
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
      ens: Ensforge.Ensforge,
      /** The send's `timeout`, for a route that waits for a receipt itself. */
      timeout?: number | undefined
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

// `wallet`, or the read client for a local account without one, signing as `account` when it signs as another.
const walletAs = (
  wallet: WalletClient | undefined,
  reader: Ensforge.ViemClient,
  account: Account | Address | undefined
): WalletClient | undefined => {
  const client = wallet ?? (isLocalAccount(account) ? reader : undefined)
  if (client === undefined || account === undefined) return wallet
  if (wallet?.account !== undefined && isAddressEqual(wallet.account.address, addressOf(account))) return wallet

  // `client` retries as it is configured to: retrying around it would prompt the wallet again.
  return createClient({ account, chain: client.chain, transport: custom(client, { retryCount: 0 }) })
}

/**
 * What a route sees of a write on `chainId`: the chain's read client, the signer, and the wallet that signs as it when
 * there is one.
 *
 * @internal
 */
export const context = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  chainId: number,
  account: Account | Address | undefined
): Effect.fn.Return<Write.Write.Via.Context, EnsforgeError.EnsforgeError> {
  const publicClient = yield* Effect.fromResult(clientOf(ens, chainId))
  const { signer, walletOn } = stateOf(ens)
  const wallet = yield* walletOn(chainId)
  // The client's signer may be a local account, which its address alone would lose.
  const address = addressOf(account)
  const signing = signer !== undefined && address !== undefined && isAddressEqual(addressOf(signer), address)
      && !isLocalAccount(account)
    ? signer
    : account

  return { chainId, account: address, publicClient, walletClient: walletAs(wallet, publicClient, signing) }
})

/**
 * Follows a step a route sent, by the reference it returned, until it lands: its transactions, or `undefined` when it
 * failed before landing and can be sent again. A failure with transactions fails as `TransactionReverted`. A route
 * without `status` is trusted to have landed the step when `send` returned, with no hashes to show. One still pending
 * after `timeout` milliseconds, when given, fails as `ReceiptTimeout`.
 *
 * @internal
 */
export const follow = Effect.fnUntraced(function*(
  via: Write.Write.Via<unknown>,
  context: Write.Write.Via.Context,
  ens: Ensforge.Ensforge,
  reference: string,
  timeout?: number | undefined
): Effect.fn.Return<ReadonlyArray<Hex> | undefined, EnsforgeError.EnsforgeError> {
  const { status } = routeOf(via)
  if (status === undefined) return []

  const settled = Effect.gen(function*() {
    for (;;) {
      const outcome = yield* status(reference, context, ens, timeout)
      if (outcome.status !== "pending") return outcome

      yield* Effect.sleep(Duration.millis(context.publicClient.pollingInterval))
    }
  })
  const outcome = timeout === undefined ? yield* settled : yield* Effect.timeoutOrElse(settled, {
    duration: Duration.millis(timeout),
    orElse: () =>
      Effect.fail(
        new ChainError.ChainError({
          reason: new ChainError.ReceiptTimeout({ detail: `the ${via.id} route still reports ${reference} pending` }),
          chainId: context.chainId
        })
      )
  })
  if (outcome.status === "success") return outcome.hashes

  const hash = outcome.hashes?.at(-1)
  if (hash === undefined) return undefined

  return yield* new ChainError.ChainError({
    reason: new ChainError.TransactionReverted({ hash, detail: `the ${via.id} route says: ${outcome.reason}` }),
    chainId: context.chainId
  })
})
