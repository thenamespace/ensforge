/**
 * @title Showing an avatar and a header
 *
 * Read a name's avatar and header image as URLs an `<img>` tag loads. NFT
 * avatars count only while the name's ETH address holds the token.
 */
import { type Ensforge, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const [avatar, header] = await Promise.all([
    // `https:` and `data:` URLs pass through. `ipfs://`, `ar://` and bare
    // CIDs go through the client's storage gateways. For an NFT
    // (`eip155:1/erc721:<contract>/<id>`), the token's metadata is fetched and
    // its image returned.
    Records.getAvatar(ens, { name }),
    // The `header` text record (ENSIP-18), read the same way.
    Records.getHeader(ens, {
      name,
      // Per-call gateways override the client's, such as a paid IPFS gateway.
      gateways: { ipfs: "https://ipfs.io" }
    })
  ])

  // Both are `null` when the record is not set, the NFT is not owned or the
  // image does not load. Show a placeholder then. A `data:image/svg+xml` URL
  // can carry scripts: load it in an `<img>`, never inline it into the page.
  return { avatar, header }
}
