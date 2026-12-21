---
"@ensforge/react": minor
---

Add `DnsReads.diagnose`, the read of `Dns.diagnose`. After a write, indexer reads now wait through `Indexer.waitForBlock`, and refresh after 5 seconds at once when the indexer's status does not report the plan's chain.
