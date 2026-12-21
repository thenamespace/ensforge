/**
 * @title Reading one record
 *
 * Read a single address, text record or content hash when that is all the
 * screen needs. Choose the coin by symbol, by chain ID or by coin type.
 */
import { type Ensforge, Records } from "@ensforge/sdk"
import { base } from "viem/chains"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Reads are independent: run them together. The client batches concurrent
  // reads on one chain into a multicall.
  const [eth, onBase, btc, url, contentHash] = await Promise.all([
    // The ETH address by default.
    Records.getAddress(ens, { name }),
    // An EVM chain by chain ID returns an `Address` too.
    Records.getAddress(ens, { name, coin: { chainId: base.id } }),
    // Any other coin returns a string in that coin's format.
    Records.getAddress(ens, { name, coin: "btc" }),
    Records.getText(ens, { name, key: "url" }),
    Records.getContentHash(ens, { name })
  ])

  return { eth, onBase, btc, url, contentHash: contentHash?.uri ?? null }
}
