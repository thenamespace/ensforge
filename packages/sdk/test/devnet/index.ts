import { Chain, Devnet } from "devnet/effect"
import { aa } from "devnet/modules/aa"
import { canonical } from "devnet/modules/canonical"
import { tokens } from "devnet/modules/tokens"

import { cutover } from "./modules/cutover.ts"
import { ensCanonical } from "./modules/ensCanonical.ts"
import { ensV1 } from "./modules/ensV1/index.ts"
import { ensV2 } from "./modules/ensV2/index.ts"
import { mocks } from "./modules/mocks.ts"

// Every chain mines a block per transaction: devnet's default `coalesce` window would add up over the hundreds of
// writes the ENS setup sends.
const l1 = Chain.ethereum({ chainId: 31337, anvil: { mining: { mode: "auto" } } })

/**
 * ENS as on Ethereum mainnet: ENSv1 with its older contract generations, ENSv2 at contracts-v2 v2.0.2 after the
 * launch, the HCA contracts and the L2 families' Ethereum resolvers. Rent is paid in mock USDC and DAI, and HCAs run
 * on EntryPoint v0.7 with devnet's bundler.
 *
 * @internal
 */
export class Mainnet extends Devnet.make("ens-mainnet").add({ l1 }).enable(
  canonical({ chains: ["l1"], include: ["multicall3", "permit2"] }),
  aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] }),
  tokens({
    chains: ["l1"],
    tokens: { USDC: { decimals: 6, name: "USD Coin" }, DAI: { decimals: 18, name: "Dai Stablecoin" } }
  }),
  ensCanonical({ chains: ["l1"] }),
  ensV1({ chains: ["l1"], network: "mainnet" }),
  mocks({ chains: ["l1"] }),
  ensV2({ chains: ["l1"], network: "mainnet" }),
  cutover({ chains: ["l1"] })
) {}

/**
 * ENS as on Sepolia, on Sepolia's ENSv2 builds: ENSv1 with the DNS contracts of ens-contracts v1.7.0, and ENSv2 after
 * Sepolia's launch, which kept the NameWrapper's owner and left `eth` unlocked.
 *
 * @internal
 */
export class Sepolia extends Devnet.make("ens-sepolia").add({ l1 }).enable(
  canonical({ chains: ["l1"], include: ["multicall3", "permit2"] }),
  aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] }),
  tokens({
    chains: ["l1"],
    tokens: { USDC: { decimals: 6, name: "USD Coin" }, DAI: { decimals: 18, name: "Dai Stablecoin" } }
  }),
  ensCanonical({ chains: ["l1"] }),
  ensV1({ chains: ["l1"], network: "sepolia" }),
  mocks({ chains: ["l1"] }),
  ensV2({ chains: ["l1"], network: "sepolia" }),
  cutover({ chains: ["l1"] })
) {}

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
