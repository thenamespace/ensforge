/**
 * @title Approving an operator
 *
 * Let a contract or another account act for every name the signer holds on a
 * contract, such as a marketplace that lists names.
 */
import { Approval, type Ensforge, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // With `name`, the write goes to the contract that holds that name. It
  // covers every name the signer holds there. On an ENSv2 registry the
  // operator gets every role the signer holds, and only `approved: false`
  // takes them away.
  const write = Approval.setOperator({ name, operator: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8", approved: true })

  const { hash } = await Write.send(ens, write)

  return hash
}
