---
"@ensforge/sdk": minor
---

The new `Dns` module reads DNS names in ENS in both APIs. It replaces `readDnsStatus` and the `dns` actions.

- `Dns.getStatus` reads whether a DNS name is imported into ENS, and what it needs to be.
- `Dns.getProof` fetches the DNSSEC proof of a name's `_ens` TXT record from the deployment's gateways, or from `gatewayUrls`.
- `Dns.getOffchainResolver` reads the resolver a gasless DNS name names in an `ENS1` TXT record (ENSIP-17).
- `Dns.getRecords` reads the DNS records and the zonehash a name stores on its resolver.
