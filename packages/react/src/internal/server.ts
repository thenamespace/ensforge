import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as Atom from "effect/reactivity/Atom"

/**
 * Gates a read atom on the server: a server render shows the value the registry holds for `source`, prefetched or
 * hydrated, and a read the registry does not hold stays loading without running. `source` is the atom that holds the
 * value, `self` by default, and the value shown is `source`'s.
 *
 * **Details**
 *
 * React reads the server value on the server, and in the browser while it hydrates (`getServerSnapshot`). Both see
 * the same values: the server's registry holds what `Prefetch.read` read, and the browser's what `HydrationBoundary`
 * hydrated before its children render. Once hydrated, the browser reads the atom itself and runs what is missing.
 *
 * @internal
 */
export const serverGate = <A extends Atom.Atom<AsyncResult.AsyncResult<any, any>>>(
  self: A,
  source: Atom.Atom<any> = self
): A =>
  Atom.withServerValue(
    self,
    // `source` rather than `self`: a server renders once, so the views over a read (polling, focus) are not built.
    // `Atom.Type<A>` is the AsyncResult `A` holds, which TypeScript cannot see through the generic.
    (get) => (get.registry.has(source) ? get(source) : AsyncResult.initial(true)) as Atom.Type<A>
  )
