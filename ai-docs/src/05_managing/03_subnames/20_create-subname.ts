/**
 * @title Creating a subname
 *
 * Create a subname under a name the signer holds, with its records, in one
 * write. ensforge picks the contracts for the parent, whether it is on ENSv1,
 * wrapped or on ENSv2.
 */
import { type Ensforge, Subname, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Subname.create({
    name: `app.${name}`,
    // On ENSv2 the subname gets a PermissionedResolver of its own, granting
    // its owner every role, unless `resolver` says otherwise.
    records: { texts: { url: "https://app.example.com" } }
  })

  // A parent on ENSv2 without a subregistry gets one in the same plan:
  // `plan.deploys` lists it. A subname that exists already fails with a
  // `NameError` (`NameNotAvailable`); `upsert: true` updates it instead.
  const { plan } = await Write.send(ens, write)

  return plan.deploys
}
