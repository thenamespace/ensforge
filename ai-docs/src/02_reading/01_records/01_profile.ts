/**
 * @title Reading a profile
 *
 * Read the records a profile page shows in one request. The selection decides
 * the shape of the result, so the type checker knows which fields exist.
 */
import { ContentHash, type Ensforge, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const records = await Records.get(ens, {
    name,
    // Text record keys. `Records.textKeys` lists the standard ones.
    texts: ["description", "url", "com.twitter"],
    // Coins by symbol, or by coin type. An EVM chain without an address of its
    // own falls back to the name's default EVM address (ENSIP-19).
    addresses: ["eth", "btc", "base"],
    contentHash: true
  })

  return {
    // `null` when the name has no resolver.
    resolver: records.resolver,
    description: records.texts.description,
    twitter: records.texts["com.twitter"],
    // EVM addresses are checksummed. Other coins use their own format, such as
    // a bech32 `bc1…` address for Bitcoin.
    eth: records.addresses.eth,
    btc: records.addresses.btc,
    base: records.addresses.base,
    // The content hash is decoded to a URI such as `ipfs://<cid>`. A gateway
    // turns it into a URL a browser loads.
    website: records.contentHash === null ? null : ContentHash.toGatewayUrl(records.contentHash.uri)
  }
}
