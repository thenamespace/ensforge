/**
 * @title Reading with Effect Atom
 *
 * The hooks are built on Effect Atom. `EnsforgeAtom.read` gives the same atom
 * a hook reads, for apps that use Effect Atom directly. `EnsforgeAtom` follows
 * `effect/reactivity`, which is unstable, so it may change in a minor release.
 */
import { EnsforgeAtom, RecordsReads } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { Effect } from "effect"
import { AtomRegistry } from "effect/reactivity"

export const program = (ens: Ensforge.Ensforge, name: string) => {
  // In a React app, the registry is the one `EnsforgeProvider` makes, and
  // `useAtomValue` from `@effect/atom-react` reads the atom.
  const registry = AtomRegistry.make()
  // One atom per client (chain, account and indexer), read and options: the
  // same one `useText({ name, key: "url" })` reads, so they share the answer.
  const url = EnsforgeAtom.read(ens, RecordsReads.getText, { name, key: "url" }, { staleTime: "1 minute" })

  // Waits for the atom's first answer. A failed read fails the Effect with the
  // sdk's typed error.
  return Effect.runPromise(AtomRegistry.getResult(registry, url, { suspendOnWaiting: true }))
}
