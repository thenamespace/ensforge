import { Chain, Devnet } from "devnet/effect"
import { aa } from "devnet/modules/aa"
import { canonical } from "devnet/modules/canonical"
import { tokens } from "devnet/modules/tokens"

import { cutover } from "../devnet/modules/cutover.ts"
import { ensCanonical } from "../devnet/modules/ensCanonical.ts"
import { ensGateways } from "../devnet/modules/ensGateways/index.ts"
import { ensV1 } from "../devnet/modules/ensV1/index.ts"
import { ensV2 } from "../devnet/modules/ensV2/index.ts"
import { l2Families } from "../devnet/modules/l2Families.ts"
import { mocks } from "../devnet/modules/mocks.ts"
import { premigration } from "../devnet/modules/premigration.ts"
import { fixtures } from "../devnet/modules/seededFixtures.ts"

/**
 * `Mainnet` answering as Ethereum mainnet (chain id 1), for bigname: it indexes only the chains it knows, and checks
 * each RPC's chain id. The modules are `Mainnet`'s, in its order. `slotsInAnEpoch: 0` makes the `safe` and `finalized`
 * tags name the latest block: the loaded state keeps only recent blocks, anvil answers older tags with `null`, and
 * bigname refuses a chain without both heads.
 *
 * @internal
 */
export class Indexed extends Devnet.make("ens-indexed").add({
  l1: Chain.ethereum({ chainId: 1, anvil: { chain: { slotsInAnEpoch: 0 }, mining: { mode: "auto" } } })
}).enable(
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
  premigration({ chains: ["l1"], profile: "mainnet" }),
  cutover({ chains: ["l1"] }),
  l2Families({ chains: ["l1"] }),
  fixtures({ chains: ["l1"], profile: "mainnet" }),
  ensGateways({ chains: ["l1"] })
) {}
