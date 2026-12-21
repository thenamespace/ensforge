---
title: "Reading L2 names"
description: "Names that live on an L2, such as Basenames, and the transports they need."
---

Some names live in an L2 namespace: their owner, expiry and records are on another chain. The parent name on
Ethereum points at the L2, and ensforge follows it. Reads such as `Records.get`, `Name.get` and `PrimaryName.get` take
these names like any other.

The namespaces the mainnet deployment lists (`Deployments.Profile.namespaces` in `@ensforge/contracts`):

- Basenames: `*.base.eth` on Base.
- Linea Names: `*.linea.eth` on Linea.
- Celonames: `*.celo.eth` on Celo.
- Durin: any second-level name whose Ethereum resolver points at a Durin registry on an L2.
- Namespace: names whose Ethereum resolver routes them to a Namespace registry on an L2, or off-chain.

A name is read on its L2 when the client reaches that chain: through `transports[chainId]`, or the chain's public RPC
while `publicRpc` is on (the default). Without either, records are read through Ethereum's Universal Resolver, which
asks the parent name's resolver, and `Name.get` reports only the name's location. Pass a transport for each L2 your
application reads: public RPCs are rate limited.

`Name.getLocation` says where a name outside ENS's registries lives: the L2 namespace, or the off-chain provider that
serves it. It answers `null` for names in ENS.
