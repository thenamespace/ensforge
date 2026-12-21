---
title: "Reading a name's state"
description: "Owner, expiry, status and where a name lives, on ENSv1, ENSv2 or an L2."
---

The `Name` module reads a name's state and works with names as text.

- `Name.get` reads the state of a name wherever it lives: ENSv1, ENSv2, an L2 namespace, or a parent's off-chain or
  wildcard resolver. `kind` says where and how it is held, and `status` whether it is registered.
- `owner` is who controls the name. ENSv1 names also have a `manager` (the registry owner) and, for `.eth`
  second-level names, a `registrant`.
- `expiry` excludes the grace period. `resolvesUntil` is when the name stops resolving, ancestors included.
- `Name.getLabel` recovers a label that is known only by its labelhash, from ENSv2's LabelStore.
- `Resolver.get` describes the resolver that serves a name. `Permission.explain` says who may change it, and why.

The pure helpers come in pairs: `Name.normalize` returns a `Result`, and `Name.normalizeUnsafe` throws an
`InputError` (`InvalidName`). The same holds for `beautify`, `namehash`, `labelhash`, `dnsEncode`, `parse` and
`toTokenId`. Normalize user input before you hash it or compare it, and show the `beautify` form.
