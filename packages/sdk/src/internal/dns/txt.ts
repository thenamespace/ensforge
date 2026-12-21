import * as Arr from "effect/Array"
import * as Str from "effect/String"
import { type Address, getAddress, isAddress } from "viem"

import type * as Dns from "../../Dns.ts"

/**
 * The owner a `_ens` TXT record names (`a=0x…`), read as `DNSRegistrar` reads it: from the first character-string that
 * holds one, in any record. Lowercase addresses count.
 *
 * @internal
 */
export const ownerOf = (records: ReadonlyArray<ReadonlyArray<string>>): Address | null => {
  for (const value of records.flat()) {
    if (!Str.startsWith("a=0x")(value)) continue

    const address = Str.slice(2)(value)
    if (isAddress(address, { strict: false })) return getAddress(address)
  }

  return null
}

/**
 * The `ENS1 <resolver> [context]` records among a name's TXT records, in order. Each record is read whole: DNS splits
 * one over 255 bytes into several character-strings, and the DNS TLD resolver joins them.
 *
 * @internal
 */
export const offchainResolversOf = (
  records: ReadonlyArray<ReadonlyArray<string>>
): ReadonlyArray<Dns.OffchainResolver> =>
  Arr.flatMap(records, (strings) => {
    const value = Arr.join(strings, "")
    if (!Str.startsWith("ENS1 ")(value)) return []

    const [resolver = "", ...rest] = Str.split(" ")(Str.trim(Str.slice(5)(value)))
    if (resolver === "") return []

    const context = Str.trim(Arr.join(rest, " "))

    return [{
      resolver: isAddress(resolver, { strict: false }) ? getAddress(resolver) : resolver,
      context: context === "" ? null : context
    }]
  })
