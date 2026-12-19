---
"@ensforge/contracts": minor
---

`@ensforge/contracts` is rebuilt for 1.3.0. Every module is a namespace of the package root (`import { Abis } from "@ensforge/contracts"`) and a subpath (`@ensforge/contracts/Abis`). The `./shared`, `./v1`, `./v2`, `./v2/experimental/hca` and `./namespaces` subpaths are removed.

`Abis` holds the ABIs of contracts-v2 v2.0.2 and ens-contracts v1.7.0, generated from their deployment records. Each ABI is the superset of the records of every live deployment, so it covers mainnet, Sepolia and the older ENSv2 implementations that names still use.

- ABI names drop the `…Abi` and `…V2Abi` suffixes: `Abis.v2.userRegistry`, `Abis.shared.textResolver`.
- `Abis.shared.errors` and `Abis.shared.events` hold every error and event of the `v1` and `v2` ABIs, plus the errors ENS calls raise from outside them.
- `Abis.v1.root` and `Abis.v1.migrationHelper` are new.
- `Abis.v1.publicResolver` follows the v1.7.0 records and no longer has `data`, `setData` and `DataChanged`. Use `Abis.shared.dataResolver`.
- The HCA ABIs move from the experimental subpath into `Abis.v2`.
