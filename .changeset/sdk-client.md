---
"@ensforge/sdk": minor
---

`Ensforge.make(options)` makes the client, and `Ensforge.fromViem(client)` makes one from a viem client. Actions take an `Ensforge` only: bare viem clients are no longer accepted.

- `Ensforge.make` replaces `Ensforge.create` and throws `ConfigError` (`UnknownChain`, `InvalidDeployment`, `ChainNotConfigured`).
- `Ensforge.fromViem` replaces `Ensforge.from` and fails with `ConfigError` (`InvalidOption`) for a client without a `chain`.
- `Ensforge.viemClient(ens, { chainId })` replaces `ens.client(chainId)`.
- The client has no `extend`: functions are imported from their modules.
- In the Effect API, `Ensforge.Ensforge` is the service, `Ensforge.layer` and `Ensforge.layerViem` provide it, and `Ensforge.make` and `Ensforge.fromViem` return Effects.
