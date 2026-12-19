---
"@ensforge/contracts": minor
---

The mainnet ENSv1 profile uses the DNS contracts ENS redeployed after ens-contracts v1.7.0: `DNSRegistrar` `0x084462610A20eFbDB686b30fe587ecA0E234D2EF`, `DNSSECImpl` `0x668ad4467129d49ECbe6274d95197797C0E262AA` and `OffchainDNSResolver` `0xA4A2d86B30896fe5c4f2A7F2Ee0BDE3dbff26924`. Sepolia keeps the v1.7.0 DNS contracts, because its Root still has the old registrar as its controller.

`V1Contracts` has a new required `root`: the owner of the root node, whose controllers can take top-level names. `Abis.v1.dnsRegistrar`, `dnssecOracle` and `offchainDnsResolver` cover both builds.
