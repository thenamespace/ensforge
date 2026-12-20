import { Chain, Devnet, Family } from "devnet/effect"
import { aa } from "devnet/modules/aa"
import { canonical } from "devnet/modules/canonical"
import { tokens } from "devnet/modules/tokens"

import { captureChain, capturedChain, captureOf } from "./modules/captures.ts"
import { cutover } from "./modules/cutover.ts"
import { ensCanonical } from "./modules/ensCanonical.ts"
import { ensGateways } from "./modules/ensGateways/index.ts"
import { ensV1 } from "./modules/ensV1/index.ts"
import { ensV2 } from "./modules/ensV2/index.ts"
import { l2Families } from "./modules/l2Families.ts"
import { l2Chains, l2Namespaces } from "./modules/l2Namespaces.ts"
import { mocks } from "./modules/mocks.ts"
import { premigration } from "./modules/premigration.ts"
import { fixtures } from "./modules/seededFixtures.ts"
import { l2Fixtures } from "./modules/seededL2Fixtures.ts"

// Every chain mines a block per transaction: devnet's default `coalesce` window would add up over the hundreds of
// writes the ENS setup sends.
const l1 = Chain.ethereum({ chainId: 31337, anvil: { mining: { mode: "auto" } } })

/**
 * ENS as on Ethereum mainnet: ENSv1 with its older contract generations, ENSv2 at contracts-v2 v2.0.2 after the
 * premigration and the launch, the HCA contracts and the L2 families' Ethereum resolvers, with every fixture seeded
 * (`l1.fixtures`) and the gateways ENS resolution reaches served locally (`l1.gateways`). Rent is paid in mock USDC
 * and DAI, and HCAs run on EntryPoint v0.7 with devnet's bundler. The L2 chains are on `L2`.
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
  premigration({ chains: ["l1"], profile: "mainnet" }),
  cutover({ chains: ["l1"] }),
  l2Families({ chains: ["l1"] }),
  fixtures({ chains: ["l1"], profile: "mainnet" }),
  ensGateways({ chains: ["l1"] })
) {}

/**
 * ENS as on Sepolia, on Sepolia's ENSv2 builds: ENSv1 with the DNS contracts of ens-contracts v1.7.0, and ENSv2 after
 * Sepolia's premigration and launch, which kept the NameWrapper's owner and left `eth` unlocked. Only the fixtures
 * whose state Sepolia's capabilities change are seeded.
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
  premigration({ chains: ["l1"], profile: "sepolia" }),
  cutover({ chains: ["l1"] }),
  fixtures({ chains: ["l1"], profile: "sepolia" }),
  ensGateways({ chains: ["l1"] })
) {}

/**
 * ENSv1 before the ENSv2 launch: the `.eth` controllers register and renew, and the NameWrapper has an owner. The
 * fixtures that need no ENSv2 are seeded.
 *
 * @internal
 */
export class V1Live extends Devnet.make("ens-v1-live").add({ l1 }).enable(
  canonical({ chains: ["l1"], include: ["multicall3"] }),
  ensCanonical({ chains: ["l1"] }),
  ensV1({ chains: ["l1"], network: "mainnet" }),
  mocks({ chains: ["l1"] }),
  premigration({ chains: ["l1"], profile: "v1Live" }),
  fixtures({ chains: ["l1"], profile: "v1Live" }),
  ensGateways({ chains: ["l1"] })
) {}

const auto = { anvil: { mining: { mode: "auto" } } } as const

/**
 * `Mainnet` with the L2 chains whose namespaces mainnet resolves: Base, OP Mainnet, Linea and Celo, each with its
 * families' contracts, Multicall3 and its fixtures (`base.l2Fixtures`).
 *
 * @internal
 */
export class L2 extends Devnet.make("ens-l2").add({
  l1,
  base: Chain.base({ chainId: l2Chains.base, ...auto }),
  optimism: Chain.opStack({ chainId: l2Chains.optimism, ...auto }),
  linea: Chain.preset(Family.presets.linea, auto),
  celo: Chain.celo({ chainId: l2Chains.celo, ...auto })
}).enable(
  canonical({ chains: ["l1", "base", "optimism", "linea", "celo"], include: ["multicall3", "permit2"] }),
  aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] }),
  tokens({
    chains: ["l1"],
    tokens: { USDC: { decimals: 6, name: "USD Coin" }, DAI: { decimals: 18, name: "Dai Stablecoin" } }
  }),
  // The L2 reverse registrars check ERC-6492 signatures through the canonical UniversalSigValidator.
  ensCanonical({ chains: ["l1", "base", "optimism", "linea", "celo"] }),
  ensV1({ chains: ["l1"], network: "mainnet" }),
  mocks({ chains: ["l1"] }),
  ensV2({ chains: ["l1"], network: "mainnet" }),
  premigration({ chains: ["l1"], profile: "mainnet" }),
  cutover({ chains: ["l1"] }),
  l2Families({ chains: ["l1"] }),
  fixtures({ chains: ["l1"], profile: "mainnet" }),
  l2Namespaces({ chains: ["base", "optimism", "linea", "celo"] }),
  l2Fixtures({ chains: ["base", "optimism", "linea", "celo"] }),
  ensGateways({ chains: ["l1", "base", "optimism", "linea", "celo"] })
) {}

/**
 * The chains `scripts devnet-capture` copies mainnet and Sepolia into: one `capture` per network, at the block the
 * recordings pinned. Tests never start it; they start `Captured`.
 *
 * @internal
 */
export class CaptureSources extends Devnet.make("ens-capture-sources").add({
  mainnet: captureChain("mainnet"),
  sepolia: captureChain("sepolia")
}).enable(captureOf("mainnet"), captureOf("sepolia")) {}

/**
 * Mainnet and Sepolia as `CaptureSources` copied them: real contracts at their real addresses, with the state the
 * recorded resolutions read, from committed state files. No test reaches an RPC; the recorded gateway answers
 * replay through MSW.
 *
 * @internal
 */
export class Captured extends Devnet.make("ens-captured").add({
  mainnet: capturedChain("mainnet"),
  sepolia: capturedChain("sepolia")
}) {}
