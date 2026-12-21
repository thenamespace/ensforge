// Renders a hook in a component and lets tests wait for a value it returns, as testing-library's `renderHook` and
// `waitFor` do, but on a signal: each render that commits checks the waiters.
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import * as React from "react"

import { actUntil, render } from "./render.test-utils.ts"

/**
 * A rendered hook.
 *
 * @internal
 */
export interface RenderedHook<P, A> {
  /** The value of the latest render. */
  readonly current: () => A
  /** Renders again with other props. */
  readonly rerender: (props: P) => Effect.Effect<void>
  /** Waits, inside `act`, until a committed render returns a value that satisfies `predicate`. */
  readonly until: (predicate: (value: A) => boolean) => Effect.Effect<A>
}

/**
 * Renders `use` with `props` in a component, inside `wrap` (a provider), and unmounts it when the scope closes.
 *
 * @internal
 */
export const renderHook = <P, A>(
  use: (props: P) => A,
  props: P,
  wrap: (children: React.ReactNode) => React.ReactNode
): Effect.Effect<RenderedHook<P, A>, never, Scope.Scope> =>
  Effect.gen(function*() {
    let latest: { readonly value: A } | undefined
    const waiters = new Set<{ readonly predicate: (value: A) => boolean; readonly done: Deferred.Deferred<A> }>()
    const check = () => {
      if (latest === undefined) return

      for (const waiter of waiters) {
        if (waiter.predicate(latest.value)) {
          waiters.delete(waiter)
          Deferred.doneUnsafe(waiter.done, Effect.succeed(latest.value))
        }
      }
    }
    const Hook = (hookProps: { readonly props: P }) => {
      const value = use(hookProps.props)
      React.useEffect(() => {
        latest = { value }
        check()
      })

      return null
    }

    const rendered = yield* render(wrap(<Hook props={props} />))

    return {
      current: () => latest!.value,
      rerender: (next) => rendered.rerender(wrap(<Hook props={next} />)),
      until: (predicate) =>
        actUntil(Effect.suspend(() => {
          const done = Deferred.makeUnsafe<A>()
          waiters.add({ predicate, done })
          check()

          return Deferred.await(done)
        }))
    }
  })
