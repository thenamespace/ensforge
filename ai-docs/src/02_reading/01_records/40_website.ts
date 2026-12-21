/**
 * @title Opening a name's website
 *
 * Read the content hash (ENSIP-7) and turn it into a URL a browser loads,
 * through a storage gateway of your choice.
 */
import { ContentHash, type Ensforge, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Decoded to `{ protocol, value, uri }`, such as `ipfs` and
  // `ipfs://<cid>`; `null` when the record is not set.
  const contentHash = await Records.getContentHash(ens, { name })
  if (contentHash === null) return null

  return {
    protocol: contentHash.protocol,
    uri: contentHash.uri,
    // `ipfs`, `ipns`, `bzz` and `ar` URIs become gateway URLs. Other
    // protocols, such as `onion`, come back as they are.
    url: ContentHash.toGatewayUrl(contentHash.uri, { ipfs: "https://dweb.link" })
  }
}
