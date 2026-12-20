# Edge-case catalog

Every name edge case ensforge's tests must account for, one file per axis. Single-letter axes are the edge-case
catalog: labels L, hierarchy H, ownership O, wrapper and roles W, resolvers R, gateways X, records K, primary names P,
registration G, time T, DNS D, migration M, accounts A, HCA Z, network F, indexer I, L2 namespaces N. `M:` axes are
the name coverage matrix: ownership `M:A`, resolution `M:B`, hierarchy `M:C`, accounts `M:D`, time `M:E`, network
`M:F`.

- Each file is `{ "axis", "title", "cases" }`. A case has an `id` (its axis and a number), a `title`, the
  `component` it concerns, the `expected` behaviour with its source, and the `domains` it touches.
- `bug: true` marks a case where SDKs are likely to be wrong. Each deserves its own regression test.
- `notApplicable` gives the reason ensforge does not test a case. No test may tag such a case, and no fixture may seed
  it.
- Fixtures declare the cases they seed (`test/devnet/fixtures/*`), and tests select them with
  `l1.fixtures.forCase("O08")`. A test declares the cases it covers in `meta: { cases: [...] }`.
- `pnpm coverage:ledger` counts the tested, n/a and pending cases, and lists the pending ones by axis.

## Decided semantics

Where sources disagree, ensforge documents and tests one meaning:

- **Normalization** (L01–L29) is ens-normalize's behaviour, tested upstream; ensforge calls it and
  does not re-test it.
- **Zero-address records** (K03, K04): an explicit zero address reads as `null`, because nothing can be
  sent to it, but it is still set: it blocks the default-EVM fallback, so the read does not return the
  default address. Indexers that treat it as missing are documented as differing (I-axis tests in 024).
- **Boundary seconds** (T01–T05), from the contracts: a v1 `.eth` name is expired at its expiry
  second (`expiry > now` to own) and renewable through `expiry + 90 days` inclusive; a wrapped name
  is not expired at its wrapper expiry second; an ENSv2 name is expired at its expiry second
  (`now >= expiry`); ENSv2 grace holds while `now - expiry < 28 days`.
- **Expired PCC child under a live parent** (W05) is seedable (`NameWrapper._normaliseExpiry` only
  caps at the parent's expiry): `v1.wrapped.sub.expired-emancipated`.
- **Re-registration creates a new resource** (O15, O17), as the contracts-v2 tests show; its
  indexing doc says otherwise.

Verified on chain while seeding (the self-checks failed until these were encoded):

- A v1 registry record whose owner was cleared reads owner `0` (the registry stores itself), still
  exists, keeps its resolver, and never falls back to the 2017 registry (O12).
- An expired parent-controlled wrapped subname keeps its owner in `getData`; only emancipated
  names lose owner and fuses at expiry (W09).
- ENSv2 grace is the registrar's: the registry already reports a name in grace as AVAILABLE, while
  the ETHRegistrar refuses to register it until grace ends (T05).
- ETHRenewerV1 renews only ENSv1 names ENSv2 reserved for them (premigrated), or reserved ones in
  ENSv2 grace; an ENSv1 name without a reservation cannot be renewed after the launch (G12).

Verified by the 1.2.0 integration reads:

- A spoofed `OffchainLookup` (sender ≠ resolver, M:B12/X05) is not rejected by the Universal
  Resolver: its batcher follows it and calls back the named sender. ensforge never answers from it
  (the callback's result decides, here a typed error).
- After the launch, ENSv1 names resolve through the ENSv1 bridge only while ENSv2 holds a
  reservation for them; the bridge reverts `UnreachableName` for a name without a usable ENSv1
  resolver, and an ENSv2 resolver on `eth` in ENSv1 loops back (O19, O30).
