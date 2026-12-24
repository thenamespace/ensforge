---
"@ensforge/sdk": patch
---

Off-chain writes (ERC-7884) are signed only when the message the resolver asks for names that resolver and carries the
write's own data. Anything else fails with `ResolverOffchain` before the wallet is asked.
