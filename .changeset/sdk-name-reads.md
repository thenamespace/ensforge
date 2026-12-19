---
"@ensforge/sdk": minor
---

`Name.get`, `Name.getLocation` and `Name.getLabel` read names in both APIs. The Promise functions take the client first: `Name.get(ens, { name })`. The Effect functions read the client from `Ensforge`.

- `Name.get` returns one `Name.State` for names on ENSv1, ENSv2, an L2 namespace or behind an off-chain gateway. An L2 name is read on its L2 when the client reaches that chain.
- `Name.getNamespace` is renamed `Name.getLocation`, and the state's `namespace` field is renamed `location`. Its type is `Name.Location`.
- The model types move: `NameState` is `Name.State`, `NameKind` is `Name.Kind`, `NameStatus` is `Name.Status`. The resolver models are `Resolver.Kind`, `Resolver.Authorization`, `Resolver.Profiles` and `Resolver.Info`.
- Reads through a client batch their contract calls with Multicall3 per chain and block.
