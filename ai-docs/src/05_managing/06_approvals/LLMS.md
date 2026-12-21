# Approvals

Three kinds of approval let another account act on a name. Each has a read and a write.

- An operator (`Approval.getOperator`, `Approval.setOperator`) acts for every name its owner holds on one contract:
  the ENSv1 registry, the `.eth` registrar, the NameWrapper, or an ENSv2 registry. With `name`, the contract is the one
  that holds that name. On an ENSv2 registry the operator gets every role the owner holds, and only
  `approved: false` takes them away.
- A token approval (`Approval.getToken`, `Approval.setToken`) is one address for one name's token: ENSv1 `.eth`
  second-level names, wrapped names and L2 names. Other names fail with `NameError` (`UnsupportedProtocol`).
- A delegate (`Approval.getDelegate`, `Approval.setDelegate`) writes one name's records on its PublicResolver. Only
  the owner the resolver checks may approve one, and the delegate loses access when the name changes hands. A
  PermissionedResolver has roles instead: use `Permission.setRecordAccess`.

## Reading a name's approvals

Check whether an account is an operator for the owner's names, which
address is approved for the name's token, and whether an account is a
delegate for the name's records.

```ts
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
```

## More examples

- **[Approving a delegate for a name's records](./20_approve-delegate.ts)**:
  Let another account write one name's records on its PublicResolver. The
  resolver keeps delegates per owner, so the delegate loses access when the
  name changes hands.
- **[Approving an operator](./30_approve-operator.ts)**:
  Let a contract or another account act for every name the signer holds on a
  contract, such as a marketplace that lists names.
- **[Approving an address for one name](./40_approve-token.ts)**:
  Approve an address for one name's token, such as an escrow contract. Only
  ENSv1 `.eth` second-level names, wrapped names and L2 names have a token
  approval.
