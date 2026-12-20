/**
 * Fixtures bigname reads differently from the chain, by design or as a known bigname behaviour: `fixture: what
 * differs` → why. The fixtures test checks the list exactly, so it only shrinks.
 *
 * @internal
 */
export const nameDifferences: Readonly<Record<string, string>> = {
  "migration.run.grace: owner 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc, chain null":
    "A registrar token has no holder once it expires; bigname keeps the registrant through grace (as `v1.unwrapped.grace`).",
  "primary.offchain-forward: not indexed":
    "A subname only a CCIP-Read gateway answers for: no event creates it on chain, so bigname has nothing to index.",
  "resolver.registry-reverts: chain error CONTRACT_REVERTED":
    "The name's ENSv2 registry reverts: ensforge fails `Name.get`, bigname serves what it indexed.",
  "v1.subname.deleted: resolver undefined, chain 0x7d297986ECCf231EeE90FBFdd936E467C254A50f":
    "An ENSv1 subname whose registry owner was cleared keeps its registry resolver; bigname serves the name without one.",
  "v1.unwrapped.grace: owner 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc, chain null":
    "A registrar token has no holder once it expires; bigname keeps the registrant through grace.",
  "v1.unwrapped.registrar-only: expiry +5356801s from the chain's":
    "A registrant without a registry owner: bigname serves only the ENSv2 reservation, which ends 62 days and 1 second after the registrar expiry.",
  "v1.unwrapped.registrar-only: owner null, chain 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc":
    "Same name: bigname serves no owner for the reservation; ensforge reports the registrant.",
  "v2.grace: status released, chain grace":
    "bigname gives ENSv2 names no grace period (grace ends at expiry); the ETHRegistrar renews through its grace period.",
  "v2.unregistered.renewed: expiry never from the chain's":
    "An unregistered ENSv2 label renewed as an ENSv1 reservation: bigname serves no expiry.",
  "v2.unregistered.renewed: status released, chain reserved":
    "Same label: bigname calls the reservation released; ensforge reports it reserved."
}

/**
 * Records bigname serves differently from the resolver: `fixture: record` → why.
 *
 * @internal
 */
export const recordDifferences: Readonly<Record<string, string>> = {
  "v1.old-registry: addr 60 0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc, chain null":
    "A name only the 2017 registry holds: bigname serves the address its 2017 resolver stores, but ENSv2 resolution does not reach the name, so `Records.get` answers null."
}
