/**
 * @title Migrating a name and finishing an interrupted migration
 *
 * Send the migration with the owner's wallet. Its value lists each migrated
 * name with its ENSv2 registry and resolver, and the subnames it left behind.
 */
import { type Ensforge, Migration, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  try {
    // `"keep"` keeps the current resolver, so no records are copied. After the
    // last step confirms, ensforge reads the name's ENSv2 state and rejects
    // with `MigrationError` (`VerificationFailed`) if it differs from the plan.
    const { value } = await Write.send(ens, Migration.migrate({ names: name, resolver: "keep" }))

    return { names: value.names, leftBehind: value.leftBehind }
  } catch (error) {
    // The transfer to ENSv2 cannot be undone. When it landed and a later step
    // did not, such as after a refused wallet prompt, the name reads as
    // migrated. Anything else goes to the caller.
    const { status } = await Migration.get(ens, { name })
    if (status !== "migrated") throw error

    // `resume: true` sends only the steps the name still needs.
    const { value } = await Write.send(ens, Migration.migrate({ names: name, resolver: "keep", resume: true }))

    return { names: value.names, leftBehind: value.leftBehind }
  }
}
