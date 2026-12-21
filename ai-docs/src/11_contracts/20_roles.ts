/**
 * @title Reading ENSv2 roles
 *
 * ENSv2 registries keep roles as bitmaps per resource and account. Read the
 * bitmap with the registry's ABI, then test it against `Roles`.
 */
import { Abis, Roles } from "@ensforge/contracts"
import { Ensforge } from "@ensforge/sdk"
import { labelhash } from "viem"
import { readContract } from "viem/actions"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const client = Ensforge.viemClient(ens)
  const ethRegistry = ens.deployment.v2?.contracts.ethRegistry
  if (ethRegistry === undefined) throw new Error("The deployment has no ENSv2")

  // A `.eth` name's ID in the ETH registry is its labelhash. Any of its IDs
  // maps to the resource roles are kept on, and to its current token.
  const id = BigInt(labelhash(name.split(".")[0]!))
  const [resource, tokenId] = await Promise.all([
    readContract(client, {
      address: ethRegistry,
      abi: Abis.v2.permissionedRegistry,
      functionName: "getResource",
      args: [id]
    }),
    readContract(client, {
      address: ethRegistry,
      abi: Abis.v2.permissionedRegistry,
      functionName: "getTokenId",
      args: [id]
    })
  ])
  const owner = await readContract(client, {
    address: ethRegistry,
    abi: Abis.v2.permissionedRegistry,
    functionName: "ownerOf",
    args: [tokenId]
  })
  const bitmap = await readContract(client, {
    address: ethRegistry,
    abi: Abis.v2.permissionedRegistry,
    functionName: "roles",
    args: [resource, owner]
  })

  // Each role is one bit of the bitmap. Its admin role, which grants and
  // revokes it, sits 128 bits higher.
  const held = Object.entries(Roles.registry)
    .filter(([, role]) => (bitmap & role) !== BigInt(0))
    .map(([role]) => role)

  return { owner, held, canSetResolver: (bitmap & Roles.registry.setResolver) !== BigInt(0) }
}
