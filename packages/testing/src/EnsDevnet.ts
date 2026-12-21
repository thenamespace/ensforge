/**
 * ENS devnets for app tests, declared for the `devnet` package. Each runs ENSv1 and ENSv2 deployed from their real
 * artifacts, with the NameWrapper, resolvers, CCIP-Read gateways and seeded name states (fixtures).
 *
 * @stability unstable
 * @since 1.3.0
 */
import { Chain, Devnet, Family } from "devnet/effect"
import { aa } from "devnet/modules/aa"
import { canonical } from "devnet/modules/canonical"
import { tokens } from "devnet/modules/tokens"

import { l2Chains } from "./internal/l2Chains.ts"
import { cutover } from "./internal/modules/cutover.ts"
import { ensGateways } from "./internal/modules/ensGateways/module.ts"
import { ensV1 } from "./internal/modules/ensV1/module.ts"
import { ensV2 } from "./internal/modules/ensV2/module.ts"
import { l2Families } from "./internal/modules/l2Families.ts"
import { l2Namespaces } from "./internal/modules/l2Namespaces.ts"
import { mocks } from "./internal/modules/mocks.ts"
import { premigration } from "./internal/modules/premigration.ts"
import { fixtures } from "./internal/modules/seededFixtures.ts"
import { l2Fixtures } from "./internal/modules/seededL2Fixtures.ts"
import { published } from "./internal/published.ts"

// Every chain mines a block per transaction: devnet's default `coalesce` window would add up over the hundreds of
// writes the ENS setup sends.
const l1: Chain.Declaration<"ethereum", 31337, undefined> = Chain.ethereum({
  chainId: 31337,
  anvil: { mining: { mode: "auto" } }
})

/**
 * ENS as on Ethereum mainnet, on chain `l1` (chain id 31337).
 *
 * **Details**
 *
 * ENSv1 runs with its older contract generations, the NameWrapper and the DNS contracts. ENSv2 runs at contracts-v2
 * v2.0.2 after the premigration and the launch, with the HCA contracts and the L2 families' Ethereum resolvers. Every
 * fixture is seeded (`l1.fixtures`), and the CCIP-Read gateways ENS resolution reaches are served locally
 * (`l1.gateways`). Rent is paid in mock USDC and DAI (`l1.tokens`), and HCAs run on EntryPoint v0.7 with devnet's
 * bundler. The Safe v1.4.1 singleton and proxy factory sit at their canonical addresses. The L2 chains are on `L2`.
 *
 * The first start runs every setup module and caches the state in `.devnet/cache`; later starts load it.
 *
 * **Example** (The declaration)
 *
 * ```ts import.meta.vitest
 * import { EnsDevnet } from "@ensforge/testing"
 *
 * EnsDevnet.Mainnet.chains.l1.chainId // => 31337
 * ```
 *
 * **Example** (A Vitest test on the devnet)
 *
 * ```ts
 * // test/devnet.ts, the file the plugin loads: devnet({ config: "./test/devnet.ts", export: "Mainnet" })
 * export { Mainnet } from "@ensforge/testing/EnsDevnet"
 *
 * // test/name.test.ts
 * import { Name } from "@ensforge/sdk"
 * import { Accounts, DevnetClient } from "@ensforge/testing"
 * import { devnetTest } from "devnet/vitest"
 * import { expect } from "vitest"
 * import { Mainnet } from "./devnet.ts"
 *
 * const test = devnetTest(Mainnet)
 *
 * test("reads a wrapped name", async ({ l1 }) => {
 *   const fixture = await l1.fixtures.byId("v1.wrapped")
 *   const ens = DevnetClient.make(l1)
 *
 *   const state = await Name.get(ens, { name: fixture.name })
 *
 *   expect(state.kind).toBe("v1-wrapped")
 *   expect(state.owner).toBe(Accounts.alice.address)
 * })
 * ```
 *
 * @stability unstable
 * @category declarations
 * @since 1.3.0
 */
export class Mainnet extends published(
  Devnet.make("ens-mainnet").add({ l1 }).enable(
    canonical({ chains: ["l1"], include: ["multicall3", "permit2", "universalSigValidator"] }),
    aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple", "safe@1.4.1"] }),
    tokens({
      chains: ["l1"],
      tokens: { USDC: { decimals: 6, name: "USD Coin" }, DAI: { decimals: 18, name: "Dai Stablecoin" } }
    }),
    ensV1({ chains: ["l1"], network: "mainnet" }),
    mocks({ chains: ["l1"] }),
    ensV2({ chains: ["l1"], network: "mainnet" }),
    premigration({ chains: ["l1"], profile: "mainnet" }),
    cutover({ chains: ["l1"] }),
    l2Families({ chains: ["l1"] }),
    fixtures({ chains: ["l1"], profile: "mainnet" }),
    ensGateways({ chains: ["l1"] })
  )
) {}

/**
 * ENS as on Sepolia, on chain `l1` (chain id 31337), with Sepolia's ENSv2 builds.
 *
 * **Details**
 *
 * ENSv1 has the DNS contracts of ens-contracts v1.7.0. ENSv2 runs after Sepolia's premigration and launch, which kept
 * the NameWrapper's owner and left `eth` unlocked. Only the fixtures whose state Sepolia's capabilities change are
 * seeded.
 *
 * **Example** (The declaration)
 *
 * ```ts import.meta.vitest
 * import { EnsDevnet } from "@ensforge/testing"
 *
 * EnsDevnet.Sepolia.chains.l1.chainId // => 31337
 * ```
 *
 * @stability unstable
 * @category declarations
 * @since 1.3.0
 */
export class Sepolia extends published(
  Devnet.make("ens-sepolia").add({ l1 }).enable(
    canonical({ chains: ["l1"], include: ["multicall3", "permit2", "universalSigValidator"] }),
    aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] }),
    tokens({
      chains: ["l1"],
      tokens: { USDC: { decimals: 6, name: "USD Coin" }, DAI: { decimals: 18, name: "Dai Stablecoin" } }
    }),
    ensV1({ chains: ["l1"], network: "sepolia" }),
    mocks({ chains: ["l1"] }),
    ensV2({ chains: ["l1"], network: "sepolia" }),
    premigration({ chains: ["l1"], profile: "sepolia" }),
    cutover({ chains: ["l1"] }),
    fixtures({ chains: ["l1"], profile: "sepolia" }),
    ensGateways({ chains: ["l1"] })
  )
) {}

/**
 * ENSv1 before the ENSv2 launch, on chain `l1` (chain id 31337).
 *
 * **Details**
 *
 * The `.eth` controllers register and renew, and the NameWrapper has an owner. There is no ENSv2. The fixtures that
 * need no ENSv2 are seeded.
 *
 * **Example** (The declaration)
 *
 * ```ts import.meta.vitest
 * import { EnsDevnet } from "@ensforge/testing"
 *
 * EnsDevnet.V1Live.chains.l1.chainId // => 31337
 * ```
 *
 * @stability unstable
 * @category declarations
 * @since 1.3.0
 */
export class V1Live extends published(
  Devnet.make("ens-v1-live").add({ l1 }).enable(
    canonical({ chains: ["l1"], include: ["multicall3", "universalSigValidator"] }),
    ensV1({ chains: ["l1"], network: "mainnet" }),
    mocks({ chains: ["l1"] }),
    premigration({ chains: ["l1"], profile: "v1Live" }),
    fixtures({ chains: ["l1"], profile: "v1Live" }),
    ensGateways({ chains: ["l1"] })
  )
) {}

const auto = { anvil: { mining: { mode: "auto" } } } as const

/**
 * `Mainnet` with the L2 chains whose namespaces mainnet resolves: `base`, `optimism`, `linea` and `celo`.
 *
 * **Details**
 *
 * Each L2 chain has its families' contracts (Basenames, Linea Names, Celonames, Durin and Namespace), Multicall3 and
 * its fixtures (`base.l2Fixtures`). `DevnetClient.make` with the `l2` option lists them in the client's deployment.
 *
 * **Example** (The declaration)
 *
 * ```ts import.meta.vitest
 * import { EnsDevnet } from "@ensforge/testing"
 *
 * Object.keys(EnsDevnet.L2.chains) // => ["l1", "base", "optimism", "linea", "celo"]
 * ```
 *
 * @stability unstable
 * @category declarations
 * @since 1.3.0
 */
export class L2 extends published(
  Devnet.make("ens-l2").add({
    l1,
    base: Chain.base({ chainId: l2Chains.base, ...auto }),
    optimism: Chain.opStack({ chainId: l2Chains.optimism, ...auto }),
    linea: Chain.preset(Family.presets.linea, auto),
    celo: Chain.celo({ chainId: l2Chains.celo, ...auto })
  }).enable(
    // The L2 reverse registrars check ERC-6492 signatures through the UniversalSigValidator.
    canonical({
      chains: ["l1", "base", "optimism", "linea", "celo"],
      include: ["multicall3", "permit2", "universalSigValidator"]
    }),
    aa({ chains: ["l1"], entryPoints: ["0.7"], accounts: ["simple"] }),
    tokens({
      chains: ["l1"],
      tokens: { USDC: { decimals: 6, name: "USD Coin" }, DAI: { decimals: 18, name: "Dai Stablecoin" } }
    }),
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
  )
) {}

/**
 * `Mainnet` answering as Ethereum mainnet (chain id 1), with every block of its setup kept, for tests with an indexer.
 *
 * **Details**
 *
 * Indexers such as bigname index only the chains they know and check each RPC's chain id, so the chain answers as
 * chain id 1. Its cached layers keep every block, transaction and receipt (`cache: { kind: "full" }`), so an indexer
 * sees the events the setup emitted. Indexers cannot follow a revert, so run its tests with `isolation: "none"`.
 *
 * **Example** (The declaration)
 *
 * ```ts import.meta.vitest
 * import { EnsDevnet } from "@ensforge/testing"
 *
 * EnsDevnet.Indexed.chains.l1.chainId // => 1
 * ```
 *
 * @stability unstable
 * @category declarations
 * @since 1.3.0
 */
export class Indexed extends published(Devnet.define({
  id: "ens-indexed",
  chains: { l1: { ...l1, chainId: 1 } as Chain.Declaration<"ethereum", 1, undefined> },
  modules: Mainnet.modules,
  cache: { kind: "full" }
})) {}
