/**
 * @title Setting a primary name
 *
 * Make a name the signer's primary name, the name apps show for its address.
 * Set it as the default for every EVM chain, as the ENS app does.
 */
import { type Ensforge, PrimaryName, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const write = PrimaryName.set({
    name,
    // `"default"` sets the name every EVM chain falls back to. The default is
    // `"eth"`, Ethereum's own; `{ chainId }` sets one L2's.
    coin: "default",
    // The name must resolve back to the address, or the write fails with a
    // `ResolverError` (`PrimaryNameMismatch`). This writes the missing
    // address first, in the same plan.
    ensureForward: true
  })

  // `name: null` clears the primary name.
  const { hash } = await Write.send(ens, write)

  return hash
}
