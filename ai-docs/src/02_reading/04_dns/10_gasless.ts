/**
 * @title Reading a gasless DNS name
 *
 * A gasless DNS name names its resolver in an `ENS1` TXT record instead of
 * being imported. Read it like any other name; read the TXT record only to
 * show how the name is set up.
 */
import { Dns, type Ensforge, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const [setup, records] = await Promise.all([
    // The resolver and context from the first usable `ENS1` record, or
    // `null` when no record names one.
    Dns.getOffchainResolver(ens, { name }),
    // Resolution finds the same TXT record itself, through the resolver of
    // the name's DNS TLD.
    Records.get(ens, { name, addresses: ["eth"], texts: ["url"] })
  ])

  return {
    resolver: setup?.resolver ?? null,
    // Text the resolver reads the records from, such as `a[60]=0x…`.
    context: setup?.context ?? null,
    eth: records.addresses.eth,
    url: records.texts.url
  }
}
