---
"@ensforge/sdk": patch
---

`Subname.create` with `upsert` no longer removes a subname when `owner` is the zero address: it is refused, as `Subname.update` does. An upsert that gives an ENSv1 subname away writes its records first instead of failing, and one that emancipates a subname whose expiry has passed uses its parent's expiry. `Subname.update` now lets the account approved for a wrapped parent's token extend its subnames. Earlier or out-of-range expiries, fuses the NameWrapper would refuse, and records an HCA cannot write while creating a wrapped subname are refused before signing.
