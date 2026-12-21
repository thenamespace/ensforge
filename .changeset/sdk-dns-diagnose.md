---
"@ensforge/sdk": minor
---

Add `Dns.diagnose(ens, { name })`: a DNSSEC report of a DNS name's `_ens` record. It lists each zone of the proof with its DS records, DNSKEYs and signatures, which algorithms and digest types the DNSSEC oracle supports, the first set the oracle refuses and its error, and a verdict.
