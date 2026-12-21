/**
 * @title Moving a name to another resolver
 *
 * Point a name at another resolver and take its records along. The records
 * are written on the new resolver first and the name switches in the same
 * step, so it never resolves to an empty profile.
 */
import { type Ensforge, Resolver, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Resolver.set({
    name,
    // An address, or `"default"`: ENSv1's public resolver for an ENSv1 name.
    // An ENSv2 name takes a resolver of its own, such as one from
    // `Resolver.deploy`.
    resolver: "default",
    // `"keep"` (the default) writes no records: the name resolves to what the
    // new resolver already holds. `"clear"` deletes those first.
    records: "copy",
    // Without an indexer only the common record keys can be read. Copy them
    // anyway; the plan warns about what stays behind.
    allowIncompleteRecords: true
  })

  // Prepare first to review the warnings, then send the prepared plan.
  const plan = await Write.prepare(ens, write)
  for (const warning of plan.warnings) console.warn(warning.code, warning.message)

  const { hash } = await Write.send(ens, plan)

  return hash
}
