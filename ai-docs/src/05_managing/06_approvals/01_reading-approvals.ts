/**
 * @title Reading a name's approvals
 *
 * Check whether an account is an operator for the owner's names, which
 * address is approved for the name's token, and whether an account is a
 * delegate for the name's records.
 */
import { Approval, type Ensforge, Name } from "@ensforge/sdk"

// The account the app asks about, such as a marketplace or a collaborator.
const account = "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner, protocol, wrapped } = await Name.get(ens, { name })
  if (owner === null) return null

  const [operator, delegate, token] = await Promise.all([
    // With `name`, the contract that holds the name: an ENSv2 registry, the
    // NameWrapper, the `.eth` registrar or the ENSv1 registry. An operator
    // acts for every name the owner holds there.
    Approval.getOperator(ens, { name, owner, operator: account }),
    // A delegate may write the name's records on its PublicResolver. A
    // PermissionedResolver has roles instead, and answers `false`.
    Approval.getDelegate(ens, { name, delegate: account }),
    // Only ENSv1 `.eth` second-level names, wrapped names and L2 names have a
    // token approval. Other names fail with a `NameError`
    // (`UnsupportedProtocol`).
    protocol === "v1" && (wrapped || name.split(".").length === 2)
      ? Approval.getToken(ens, { name })
      : Promise.resolve(null)
  ])

  return { operator, delegate, token }
}
