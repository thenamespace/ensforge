---
title: "ENSv1 operations"
description: "The manager, TTL and reclaim of ENSv1 names, which ENSv2 names do not have."
---

An unwrapped `.eth` name on ENSv1 has a registrant, who holds its token, and a manager, whom the ENS registry names.

- `Name.setManager({ name, manager })` hands the registry record on.
- `Name.reclaim({ name })` points the registry record back at the registrant, or at `owner`.
- `Name.setTtl({ name, ttl })` sets how long resolvers may cache the name's records, in seconds.
- ENSv2 names fail with `NameError` (`UnsupportedProtocol`). So does a wrapped name for `setManager` and `reclaim`.
