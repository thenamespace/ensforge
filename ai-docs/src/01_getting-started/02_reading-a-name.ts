/**
 * @title Reading a name
 *
 * Resolve a name to its address, then read a few of its records. Each function
 * takes the client first and the call's options second, and returns a Promise.
 */
import { type Ensforge, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // The ETH address, or `null` when the name has none. ensforge normalizes the
  // name and finds its resolver, on ENSv1 or ENSv2, so the caller passes the
  // name as the user typed it.
  const address = await Records.getAddress(ens, { name })

  // `Records.get` reads several records in one request. The result has only
  // the fields you select, and a record that is not set is `null`.
  const profile = await Records.get(ens, {
    name,
    texts: ["url", "description"],
    addresses: ["btc"]
  })

  return {
    address,
    url: profile.texts.url,
    description: profile.texts.description,
    btc: profile.addresses.btc
  }
}
