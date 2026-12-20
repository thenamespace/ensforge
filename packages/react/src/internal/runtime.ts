import * as EnsforgeService from "@ensforge/sdk/effect/Ensforge"
import type * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Layer from "effect/Layer"
import * as Atom from "effect/reactivity/Atom"

// One runtime per client object, so every atom of a client shares its built services and the registry builds them
// once. Clients are immutable, so the runtime never goes stale; a new client gets a new runtime.
const runtimes = new WeakMap<Ensforge.Ensforge, Atom.AtomRuntime<EnsforgeService.Ensforge>>()

/**
 * The atom runtime that provides `client` as the `Ensforge` service to the atoms that read with it. Its global layer
 * carries the registry's `Reactivity`, so `Atom.withReactivity` and `Reactivity.invalidate` reach every read.
 *
 * @internal
 */
export const runtimeFor = (client: Ensforge.Ensforge): Atom.AtomRuntime<EnsforgeService.Ensforge> => {
  const existing = runtimes.get(client)
  if (existing !== undefined) return existing

  const runtime = Atom.runtime(Layer.succeed(EnsforgeService.Ensforge, client))
  runtimes.set(client, runtime)

  return runtime
}
