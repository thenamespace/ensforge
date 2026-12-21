/**
 * @title Signing a primary name claim for L2s
 *
 * Sign one claim for several L2s, with no transaction. Anyone can relay it on
 * each chain, so the account needs no gas there.
 */
import { type Ensforge, PrimaryName } from "@ensforge/sdk"
import { arbitrum, optimism } from "viem/chains"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // The client's signer signs the registrar's message, without switching
  // chains. Chain ids go in ascending order, and the claim expires within an
  // hour. The name must resolve to the signer on each chain, through the
  // chain's address or its default EVM address, or signing fails with a
  // `ResolverError` (`PrimaryNameMismatch`).
  const { claim, signature } = await PrimaryName.signClaim(ens, { name, chainIds: [optimism.id, arbitrum.id] })

  // The claim is plain JSON: send it to the server that relays it. There, a
  // client that reaches each chain sends
  // `PrimaryName.set({ claim, signature, coin: { chainId } })` for each one.
  return { claim, signature }
}
