---
title: "Reading DNS names"
description: "DNS names imported into ENS, and names resolved off-chain through DNSSEC."
---

DNS names, such as `example.com`, work in ENS in two ways. Reads such as `Records.get` and `Name.get` handle both, so
the caller passes the DNS name like any other.

- An imported name has an owner in the ENSv1 registry. The DNS registrar gives it to the address in the name's
  `_ens` TXT record (`a=0x…`), with a DNSSEC proof of that record. `Dns.getStatus` says whether a name is imported
  and what to do next (`action`). `Dns.claim` imports it. Claiming a name the sender already owns keeps its resolver.
- A gasless name is not imported. An `ENS1 <resolver> [context]` TXT record on the name names its resolver
  (ENSIP-17). `Dns.getOffchainResolver` reads that record.
- `Dns.diagnose` explains, zone by zone, why the DNSSEC oracle refuses a proof.
- `Dns.getRecords` reads the DNS record sets a resolver stores for any ENS name.

DNSSEC proofs come from ENSIP-17 gateways. Only `Dns.getStatus` and `Dns.claim` verify them on-chain. A name outside
DNS, such as a `.eth` name, fails with `InputError` (`InvalidName`).
