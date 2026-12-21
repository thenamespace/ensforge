/**
 * @title Planning a migration
 *
 * Prepare a migration to see its steps and warnings before the owner signs.
 * Records are copied to the name's new resolver and fail closed: pass the
 * profile, or configure an indexer that lists the record keys.
 */
import { type Ensforge, Migration, MigrationError, Name, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // Without an indexer, ensforge cannot list every record key the resolver
  // holds, so it needs the profile to copy. Read the records the app knows.
  const profile = await Records.get(ens, { name, texts: ["url", "description", "avatar"], addresses: ["eth"] })
  const texts = Object.fromEntries(Object.entries(profile.texts).filter(([, value]) => value !== null))

  const write = Migration.migrate({
    names: { name, records: { texts, addresses: { eth: profile.addresses.eth } } },
    // A new PermissionedResolver for the name; `"keep"` keeps the current one.
    resolver: "new"
  })

  try {
    const plan = await Write.prepare(ens, write, { account: owner })

    return {
      steps: plan.steps.map((step) => step.description),
      // `NOT_ATOMIC` when the steps after the irreversible transfer are
      // separate transactions; an interrupted migration finishes with
      // `resume: true`.
      warnings: plan.warnings.map((warning) => warning.code)
    }
  } catch (error) {
    if (!MigrationError.isMigrationError(error)) throw error

    // `NotEligible` names the blockers, `RecordsUnknown` the records that
    // could not be read, before anything is signed.
    return { refused: error.reason._tag }
  }
}
