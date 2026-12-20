---
"@ensforge/sdk": patch
---

Records reads return the texts and addresses of DNS names whose resolver answers them unencoded, as ENS's ExtendedDNSResolver on mainnet does. They used to read as `null`. A failed call through a DNS resolver still reads as missing.
