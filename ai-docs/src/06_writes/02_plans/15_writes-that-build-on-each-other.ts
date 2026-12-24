/**
 * @title Sending writes that build on each other
 *
 * Point a name at a new resolver, write its records there and make it the
 * signer's primary name, in one send. Each write of an array is planned as if
 * the ones before it had landed.
 */
import { type Ensforge, PrimaryName, Records, Resolver, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const address = ens.account
  if (address === undefined) throw new Error("The client has no signer")

  const { value, plan } = await Write.send(ens, [
    // `"default"` is ENSv1's public resolver, for an ENSv1 name.
    Resolver.set({ name, resolver: "default" }),
    // Written on the new resolver, although the name still points at the old
    // one while the send is planned.
    Records.set({ name, addresses: { eth: address }, texts: { url: "https://example.com" } }),
    // A primary name must resolve back to the address. The record above makes
    // it so.
    PrimaryName.set({ name })
  ])

  // A write that must read what an earlier one changes fails with `PlanError`
  // (`PlanStale`) before anything is signed. `records: "copy"` after a
  // `Records.set` of the same name is one: send the records first, on their
  // own.
  return { values: value.length, steps: plan.steps.map((step) => step.id) }
}
