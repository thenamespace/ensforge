## Using the contracts package

`@ensforge/contracts` holds the data ensforge calls ENS with, for any viem code: the ABIs, the deployment addresses,
and the roles, interface IDs and fuses the calls take. It has no runtime dependency but `viem`, and no Effect.

```sh
pnpm add @ensforge/contracts viem
```

- `Abis` holds viem-ready `as const` ABIs, grouped by `v1`, `v2`, `shared`, `basenames`, `celonames`, `durin`,
  `namespace` and `safe`. Each group's `interfaces` holds trimmed ABIs of the interfaces callers code against.
- `Deployments` holds the addresses of ENSv1 and ENSv2 on mainnet (`Deployments.mainnet`) and Sepolia
  (`Deployments.sepolia`), the L2 namespaces they resolve, and lookups: `get`, `describe`, `namespaceOf`.
- `Roles` holds the ENSv2 role bitmaps, `InterfaceIds` the ERC-165 interface IDs, and `Fuses` the NameWrapper fuses.
- `VerifiableProxy` predicts the addresses ENSv2's VerifiableFactory deploys. `HcaSession` (unstable) builds the
  EIP-712 session approval an HCA owner signs.
- `Deployments.defineUnsafe` checks a custom profile, such as a fork or a devnet, and `Deployments.issues` lists its
  problems without throwing. Pass a profile to the sdk as `Ensforge.make({ chain, deployment })`.
