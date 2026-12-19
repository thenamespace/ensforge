import { Chain, Devnet } from "devnet/effect"

import { ensCanonical } from "./modules/ensCanonical.ts"

// Every chain mines a block per transaction: devnet's default `coalesce` window would add up over the hundreds of
// writes the ENS setup sends.
const l1 = Chain.ethereum({ chainId: 31337, anvil: { mining: { mode: "auto" } } })

/**
 * ENS as on Ethereum mainnet: ENSv1 with its older contract generations, ENSv2 at contracts-v2 v2.0.2 after the
 * launch, the HCA contracts and the L2 families' Ethereum resolvers.
 *
 * @internal
 */
export class Mainnet extends Devnet.make("ens-mainnet").add({ l1 }).enable(ensCanonical({ chains: ["l1"] })) {}
