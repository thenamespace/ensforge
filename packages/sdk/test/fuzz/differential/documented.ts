/**
 * Known differences between ensforge and viem over the seeded fixtures, as `<fixture> <read>` → why ensforge reads
 * differently. A difference not listed fails the lane, and so does a listed one that no longer occurs.
 *
 * @internal
 */
export const documented: Readonly<Record<string, string>> = {}

const add = (reason: string, keys: ReadonlyArray<string>) => {
  for (const key of keys) (documented as Record<string, string>)[key] = reason
}

const both = (ids: ReadonlyArray<string>) => ids.flatMap((id) => [`${id} address`, `${id} url`])

add(
  "ensforge reports a gateway that does not answer as GatewayRequestFailed; viem returns null. The devnet serves no " +
    "gateway for these resolvers (the namespace parents ask one about the parent itself).",
  [
    ...both(["resolver.offchain", "migration.records.offchain", "namespaces.parent.linea", "namespaces.parent.durin"]),
    "resolver.spoofed-offchain-lookup address"
  ]
)

add(
  "ensforge refuses an OffchainLookup whose sender is not the contract that reverted (EIP-3668); viem returns null.",
  both(["dns.offchain.non-ccip-aware"])
)

add(
  "ensforge reports a DNSSEC proof the oracle cannot verify as DnssecProofFailed; viem returns null.",
  both(["dns.proof.expired", "dns.proof.not-yet-valid", "dns.proof.unknown-algorithm", "dns.proof.wildcard"])
)

add("ensforge reports the resolver's InvalidTXT revert as ContractReverted; viem returns null.", [
  "dns.proof.malformed url"
])

add(
  "The ExtendedDNSResolver answers records unencoded (a bare address, a bare string); ensforge reads them, viem fails " +
    "to ABI-decode them.",
  [...both(["dns.offchain"]), "dns.imported.no-resolver address", "dns.offchain.several address"]
)
