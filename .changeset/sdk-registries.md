---
"@ensforge/sdk": minor
---

`Registry` holds ENSv2 registry reads and writes. Each write is a pure constructor: send it with `Write.send`. The Effect API (`@ensforge/sdk/effect`) has the same functions.

- `registry.get` is `Registry.get`. It takes exactly one of `name` and `registry` and returns `Registry.Info`, or `null`. With `strict` it fails with `NameError` (`RegistryNotFound`). `kind` is `root`, `eth`, `user`, `wrapper` or `unknown`, read from the deployment's addresses and ERC-165. `upgrade.blocker` is a `Registry.UpgradeBlocker`.
- `registry.deploy` is `Registry.deploy`. The new address is the write's `value.registry` and is in `plan.deploys`. Grants take `Role.RegistryName` names or a bitmap. With `attachTo` and a deploying account that is not the owner, that account gets only the root `setParent` role, not every root role.
- `registry.attach` is `Registry.attach`. It refuses an address that is no registry, the root registry and the `.eth` registry with `InputError` (`InvalidAddress`). It refuses to replace a subregistry without `replace` (`NameError` `SubregistryExists`). The send checks again right before the step, so a subregistry set in between fails with `PlanError` (`PlanStale`). A name known only by its labelhash takes its label from the LabelStore for `setParent`. Otherwise the plan warns `REGISTRY_PARENT_UNSET`. An older registry implementation warns `REGISTRY_UPGRADE_AVAILABLE`.
- `registry.setUri` is `Registry.setUri`. It keeps the current renderer unless `renderer` is given. `null` removes it.
- `registry.upgrade` is `Registry.upgrade`. A target that does not accept the current implementation, or that an emancipated registry's upgrade set does not list, fails with `InputError` (`UpgradeNotApproved`) before signing. So does a registry on an implementation no later one accepts (KL-23).
- Deploy, attach, setUri and upgrade check the account's registry roles before signing and fail with `AuthorizationError` (`MissingRoles`).
- The `…Sync` variants and `.prepare`, `.simulate` and `.estimateGas` are gone. Use `Write.send`, `Write.prepare`, `Write.simulate` and `Write.estimateGas`.
