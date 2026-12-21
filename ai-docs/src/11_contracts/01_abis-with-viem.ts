/**
 * @title Calling ENS with viem
 *
 * Pass an ABI from `Abis` and an address from the deployment to viem. The ABIs
 * are `as const`, so viem types the function names, arguments and results.
 */
import { Abis } from "@ensforge/contracts"
import { Ensforge } from "@ensforge/sdk"
import { namehash } from "viem"
import { readContract } from "viem/actions"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Without the sdk, use `createPublicClient({ chain: mainnet, transport })`
  // and `Deployments.mainnet`. Here the sdk's client gives both: the viem client
  // it reads with, and the deployment of its chain (a devnet in this example).
  const client = Ensforge.viemClient(ens)
  const registry = ens.deployment.v1?.contracts.registry
  if (registry === undefined) throw new Error("The deployment has no ENSv1 registry")

  const node = namehash(name)
  // ENSv1's registry: the name's owner and resolver.
  const [owner, resolver] = await Promise.all([
    readContract(client, { address: registry, abi: Abis.v1.ensRegistry, functionName: "owner", args: [node] }),
    readContract(client, { address: registry, abi: Abis.v1.ensRegistry, functionName: "resolver", args: [node] })
  ])
  // A resolver profile's ABI from `Abis.shared`: ENSv1 and ENSv2 resolvers
  // share it.
  const url = await readContract(client, {
    address: resolver,
    abi: Abis.shared.textResolver,
    functionName: "text",
    args: [node, "url"]
  })

  return { owner, resolver, url }
}
