/**
 * @title Previewing a resolver change
 *
 * Show what a name's resolver is and which records would move with the name
 * before switching it to another resolver.
 */
import { type Ensforge, Resolver } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const [resolver, copy] = await Promise.all([
    // `null` when nothing serves the name.
    Resolver.get(ens, { name }),
    // What `Resolver.set` with `records: "copy"` would write on the new
    // resolver. Values are read from the resolver itself, never through a
    // gateway.
    Resolver.getRecordCopy(ens, { name })
  ])

  return {
    // Such as `"public-resolver"` or `"permissioned-resolver"`.
    kind: resolver?.kind ?? null,
    // `"owner"` or `"roles"`: who may write records there.
    authorization: resolver?.authorization ?? null,
    copied: Object.keys(copy.records.texts ?? {}),
    // Records the copy leaves behind, such as a public key.
    notCopied: copy.notCopied,
    // `false` without an indexer: only the common keys are read. A copy that
    // is not complete needs `allowIncompleteRecords` to be sent.
    complete: copy.complete
  }
}
