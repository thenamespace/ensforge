/**
 * @title Checking what a resolver supports
 *
 * Ask a resolver which profiles it implements with ERC-165 before calling it.
 * `InterfaceIds` has the IDs of the resolver profiles and of ENSv2's contracts.
 */
import { Abis, InterfaceIds } from "@ensforge/contracts"
import { Ensforge } from "@ensforge/sdk"
import { namehash } from "viem"
import { readContract } from "viem/actions"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const client = Ensforge.viemClient(ens)
  const registry = ens.deployment.v1?.contracts.registry
  if (registry === undefined) throw new Error("The deployment has no ENSv1 registry")

  const resolver = await readContract(client, {
    address: registry,
    abi: Abis.v1.ensRegistry,
    functionName: "resolver",
    args: [namehash(name)]
  })

  // One `supportsInterface` call per profile. The client batches them into a
  // multicall.
  const supports = (interfaceId: `0x${string}`) =>
    readContract(client, {
      address: resolver,
      abi: Abis.shared.erc165,
      functionName: "supportsInterface",
      args: [interfaceId]
    })
  const [text, contenthash, extended, permissioned] = await Promise.all([
    supports(InterfaceIds.resolverProfiles.text),
    supports(InterfaceIds.resolverProfiles.contenthash),
    // ENSIP-10: the resolver answers for names below it too (wildcards).
    supports(InterfaceIds.resolverProfiles.extended),
    // An ENSv2 PermissionedResolver, whose records are guarded by roles.
    supports(InterfaceIds.resolver.permissionedResolver)
  ])

  return { resolver, text, contenthash, extended, permissioned }
}
