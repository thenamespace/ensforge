/**
 * @title Looking up deployments
 *
 * Read ENS addresses from the built-in profiles, name an address you meet,
 * and check a custom profile for a fork or a devnet.
 */
import { Deployments } from "@ensforge/contracts"

export const program = async () => {
  // The profile of a chain, or `undefined` when ensforge ships none.
  const sepolia = Deployments.get({ chainId: 11155111 })

  // ENSv2 is `active` on mainnet. ENSv1 is `legacy`: kept for reading names that
  // have not migrated.
  const status = { v1: Deployments.mainnet.v1.status, v2: Deployments.mainnet.v2.status }

  // The role an address plays, such as a contract in a transaction history.
  const described = Deployments.describe({ chainId: 1, address: Deployments.mainnet.v2.contracts.ethRegistry })

  // The L2 namespace a parent name's resolver belongs to: Basenames here.
  const namespace = Deployments.namespaceOf({
    profile: Deployments.mainnet,
    resolver: Deployments.mainnet.namespaces.basenames.l1Resolver
  })

  // A fork of mainnet on another chain ID: `issues` lists what is wrong
  // without throwing, and `defineUnsafe` throws `InvalidProfileError`.
  const fork = { ...Deployments.mainnet, chainId: 31337 }
  const problems = Deployments.issues(fork)

  return { sepolia: sepolia?.name, status, described, namespace, problems }
}
