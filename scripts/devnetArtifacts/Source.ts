import type { Address } from "viem"

import type { Repository } from "../contracts/sources.ts"

/** Where one devnet artifact comes from. */
export type Source =
  /** Creation code and ABI from a deployment record, as deployed. */
  | { readonly kind: "deployment"; readonly repository: Repository; readonly file: string }
  /**
   * Compiled from a build-info's standard-JSON input with its exact compiler, optionally with extra source files
   * from the same repository (`add`) or from `packages/sdk/test/devnet/contracts` (`local`), each as
   * `sourceName` → file.
   */
  | {
    readonly kind: "build"
    readonly repository: Repository
    readonly buildInfo: string
    readonly contract: string
    readonly add?: { readonly [sourceName: string]: string }
    readonly local?: { readonly [sourceName: string]: string }
  }
  /** ensforge's own contracts under `packages/sdk/test/devnet/contracts`, compiled with solc 0.8.27. */
  | { readonly kind: "local"; readonly file: string; readonly contract: string }
  /**
   * Mainnet runtime code at `address`, placed at the same address on the devnet: canonical singletons, and old ENS
   * generations no source reproduces. `abi` names the artifact whose ABI covers the code. The code is read with
   * `ENSFORGE_MAINNET_RPC_URL`; without it the committed code is kept, since code at an address never changes.
   */
  | { readonly kind: "runtime"; readonly address: Address; readonly abi?: string }
  /**
   * Creation code Sourcify recompiled from the verified sources of the contract at `address` on `chainId` (an exact
   * match), with its ABI: contracts from outside ENS's repositories.
   */
  | { readonly kind: "sourcify"; readonly chainId: number; readonly address: Address }

/** A deployment record of ens-contracts on mainnet. */
export const v1Deployment = (name: string, repository: Repository = "ens-contracts"): Source => ({
  kind: "deployment",
  repository,
  file: `deployments/mainnet/${name}.json`
})

/** A deployment record of contracts-v2, as `<folder>/<file>` under `contracts/deployments`. */
export const v2Deployment = (file: string): Source => ({
  kind: "deployment",
  repository: "contracts-v2",
  file: `contracts/deployments/${file}`
})

/** contracts-v2's default mainnet build: the v2 sources, its pinned ens-contracts tree and the test mocks. */
export const defaultV2BuildInfo =
  "contracts/deployments/mainnet/build-info/solc-0_8_25-b30e6dc9a03b37f6a0b89af5d02a73d3993944f7.json"

/** A contract compiled from contracts-v2's default mainnet build. */
export const v2Build = (contract: string): Source => ({
  kind: "build",
  repository: "contracts-v2",
  buildInfo: defaultV2BuildInfo,
  contract
})

/** The ens-contracts sources inside contracts-v2's builds. */
export const ensContracts = "project/lib/ens-contracts/contracts"

/** The exact Sourcify match at `address` on `chainId`. */
export const sourcify = (chainId: number, address: Address): Source => ({ kind: "sourcify", chainId, address })

/** A contract of ensforge's own, in `packages/sdk/test/devnet/contracts/<file>`. */
export const local = (file: string, contract: string): Source => ({ kind: "local", file, contract })
