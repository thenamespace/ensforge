---
"@ensforge/sdk": minor
---

`Dns.claim` imports a DNS name into ENSv1 with a DNSSEC proof of its `_ens` TXT record, as 1.2's `dns.claim` did.

- Anyone may send it: the name goes to the address in the TXT record.
- Sent by the DNS owner, the name also gets a resolver, the ENSv1 PublicResolver unless `resolver` names another, and with `address` its ETH address.
- It checks the name as `Dns.getStatus` does before planning, and fails with `DnsError` for a name the registrar would refuse.
