import { Chain, Devnet } from "devnet/effect"
import { canonical } from "devnet/modules/canonical"

import { ensCanonical } from "./modules/ensCanonical.ts"
import { ensV1 } from "./modules/ensV1/index.ts"
import { mocks } from "./modules/mocks.ts"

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

/**
 * ENSv1 before the ENSv2 launch: the `.eth` controllers register and renew, and the NameWrapper has an owner.
 *
 * @internal
 */
export class V1Live extends Devnet.make("ens-v1-live").add({ l1 }).enable(
  canonical({ chains: ["l1"], include: ["multicall3"] }),
  ensCanonical({ chains: ["l1"] }),
  ensV1({ chains: ["l1"], network: "mainnet" }),
  mocks({ chains: ["l1"] })
) {}
