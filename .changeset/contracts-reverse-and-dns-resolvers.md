---
"@ensforge/contracts": minor
---

The ENSv1 profiles list more of ENS's resolvers, and the off-chain provider table follows the chain.

- `V1Contracts.defaultReverseResolver` is the resolver of `reverse`, which answers `default.reverse` names. Its ABI is `Abis.v1.defaultReverseResolver`.
- `V1.extendedDnsResolvers` lists ENS's ExtendedDNSResolver builds, which gasless DNS names name in their `ENS1` records. The first is the one `dnsname.ens.eth` names.
- The Sepolia profile adds `wrappedEthRegistrarController`.
- The Clave provider is `unavailable`: `clv.eth` expired. The Namespace provider no longer lists `offchainsub.eth`, which expired.
