// React's `act` and `createRoot` are Promise and callback APIs: these helpers are the one place react tests bridge
// them to Effect, so the tests themselves stay `it.effect`.
import * as Effect from "effect/Effect"
import type * as Scope from "effect/Scope"
import { act, type ReactNode } from "react"
import { createRoot, hydrateRoot, type Root } from "react-dom/client"

/**
 * A tree rendered into a jsdom container.
 *
 * @internal
 */
export interface Rendered {
  readonly container: HTMLElement
  /** Renders another element in the same root, inside `act`. */
  readonly rerender: (element: ReactNode) => Effect.Effect<void>
}

/**
 * Renders `element` into a fresh container inside `act`, and unmounts it when the test's scope closes.
 *
 * @internal
 */
export const render = (element: ReactNode): Effect.Effect<Rendered, never, Scope.Scope> =>
  Effect.map(
    Effect.acquireRelease(
      Effect.promise(async () => {
        const container = document.createElement("div")
        document.body.append(container)
        const root = createRoot(container)
        await act(async () => root.render(element))

        return { container, root }
      }),
      ({ container, root }: { readonly container: HTMLElement; readonly root: Root }) =>
        Effect.promise(async () => {
          await act(async () => root.unmount())
          container.remove()
        })
    ),
    ({ container, root }) => ({
      container,
      rerender: (next) => Effect.promise(() => act(async () => root.render(next)))
    })
  )

/**
 * Runs `effect` inside `act`, so the React updates that happen while it waits (an atom settling, a refresh) are
 * applied before it returns. Wait on a signal, such as a `Deferred` a component completes, never on time.
 *
 * @internal
 */
export const actUntil = <A, E>(effect: Effect.Effect<A, E>): Effect.Effect<A, E> =>
  Effect.flatMap(Effect.promise(() => act(() => Effect.runPromiseExit(effect))), (exit) => exit)

/**
 * Hydrates `html`, a server render of `element`, in a fresh container inside `act`, as a browser does, and unmounts it
 * when the test's scope closes. `errors` collects what React recovered from, such as a hydration mismatch.
 *
 * @internal
 */
export const hydrate = (
  html: string,
  element: ReactNode
): Effect.Effect<Rendered & { readonly errors: ReadonlyArray<unknown> }, never, Scope.Scope> =>
  Effect.map(
    Effect.acquireRelease(
      Effect.promise(async () => {
        const container = document.createElement("div")
        container.innerHTML = html
        document.body.append(container)
        const errors: Array<unknown> = []
        const root = await act(async () =>
          hydrateRoot(container, element, { onRecoverableError: (error) => errors.push(error) })
        )

        return { container, root, errors }
      }),
      ({ container, root }) =>
        Effect.promise(async () => {
          await act(async () => root.unmount())
          container.remove()
        })
    ),
    ({ container, root, errors }) => ({
      container,
      errors,
      rerender: (next) => Effect.promise(() => act(async () => root.render(next)))
    })
  )
