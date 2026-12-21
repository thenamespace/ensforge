/**
 * @title Transferring a name
 *
 * Send a name to another account, or to the account another name points at.
 * ensforge picks the call for the name: the registrar or NameWrapper token on
 * ENSv1, the registry token on ENSv2, or the name's L2.
 */
import { type Ensforge, Name, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = Name.transfer({
    name,
    // An address, or a name whose ETH address receives it.
    to: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
    // Write `to` as the name's ETH address first, while the sender still
    // controls the records.
    setEthAddress: true
  })

  // On ENSv2, a registry that does not allow a safe transfer gets an unsafe
  // one, with the warning `TRANSFER_UNSAFE`. `unsafe: false` refuses instead.
  const { plan, hash } = await Write.send(ens, write)

  return { hash, warnings: plan.warnings.map((warning) => warning.code) }
}
