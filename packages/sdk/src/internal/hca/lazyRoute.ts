import * as Effect from "effect/Effect"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Hca from "../../Hca.ts"
import type * as HcaError from "../../HcaError.ts"
import type * as Write from "../../Write.ts"
import { make as makeVia, type Route, routeOf } from "../write/route.ts"

/**
 * `Hca.route`: a route that loads its implementation (`route.ts`: executor choice, sessions, funding, approvals) the
 * first time the pipeline asks it for anything, so an app that only names the route does not ship it up front. The
 * loaded route keeps its own state (the executor `prepare` chose) for every later member.
 *
 * @internal
 */
export const lazyRoute = (options?: Hca.route.Options): Write.Write.Via<HcaError.HcaError> => {
  let loaded: Route<EnsforgeError.EnsforgeError> | undefined
  const load = Effect.suspend(() =>
    loaded === undefined
      ? Effect.map(Effect.promise(() => import("./route.ts")), (module) => {
        loaded ??= routeOf(module.makeRoute(options))

        return loaded
      })
      : Effect.succeed(loaded)
  )
  // `makeRoute` defines every member; the pipeline only calls those a route has.
  const member = <K extends "sender" | "prepare" | "send" | "status">(
    route: Route<EnsforgeError.EnsforgeError>,
    key: K
  ) => route[key] as NonNullable<Route<EnsforgeError.EnsforgeError>[K]>

  return makeVia<EnsforgeError.EnsforgeError>({
    id: "hca",
    sender: (context, ens) => Effect.flatMap(load, (route) => member(route, "sender")(context, ens)),
    prepare: (plan, context, ens) => Effect.flatMap(load, (route) => member(route, "prepare")(plan, context, ens)),
    send: (step, context, ens) => Effect.flatMap(load, (route) => member(route, "send")(step, context, ens)),
    status: (reference, context, ens, timeout) =>
      Effect.flatMap(load, (route) => member(route, "status")(reference, context, ens, timeout))
  }) as Write.Write.Via<HcaError.HcaError>
}
