/**
 * @title Setting the metadata of a registry's tokens
 *
 * Set the ERC-1155 metadata URI wallets and marketplaces read for the
 * subnames a registry holds.
 */
import { type Ensforge, Registry, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // `{id}` is replaced with each token's id, as ERC-1155 defines. It needs the
  // registry's root `setUri` role.
  const write = Registry.setUri({ name, uri: "https://example.com/metadata/{id}.json" })

  const { hash } = await Write.send(ens, write)

  return hash
}
