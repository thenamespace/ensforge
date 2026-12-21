/**
 * @title Giving a name a resolver of its own
 *
 * Deploy an ENSv2 PermissionedResolver with the name's records and point the
 * name at it, in one plan. The signer gets every role on the new resolver.
 */
import { type Ensforge, Resolver, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Resolver.deploy({
    name,
    // Written while the resolver initializes.
    records: { texts: { url: "https://example.com" } },
    // Another account that may write text records on this resolver. Roles at a
    // resolver's root cover every name on it.
    grants: [{ account: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", roles: ["setText"] }]
  })

  // The address is known before sending: it is in `plan.deploys` too.
  const { value } = await Write.send(ens, write)

  return value.resolver
}
