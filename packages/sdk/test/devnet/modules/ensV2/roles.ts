import { Roles } from "@ensforge/contracts"

const { registry: role } = Roles

const ownerRoot = role.registrar | role.registrarAdmin | role.registerReserved | role.registerReservedAdmin
  | role.setParent | role.setParentAdmin | role.renew | role.renewAdmin | role.setUri | role.setUriAdmin | role.canName
  | role.canNameAdmin

/**
 * The registry root roles mainnet's ENSv2 deploy granted, read from its `EACRolesChanged` events. The `.eth`
 * registry's deployer holds only the admin of `registrar` and `renew`, so it can grant them but not register.
 *
 * @internal
 */
export const deploymentRoles = {
  /** The root registry's deployer, and each registry's owner after the launch. */
  ownerRoot,
  ethRegistryDeployer: role.registrarAdmin | role.registerReservedAdmin | role.setParent | role.setParentAdmin
    | role.renewAdmin | role.setUri | role.setUriAdmin | role.canName | role.canNameAdmin,
  /** The owner's roles on each registry until the launch. */
  registryManager: role.canName | role.setUri,
  ethRegistrar: role.registrar | role.renew,
  ethRenewerV1: role.renew,
  migrationController: role.registerReserved,
  temporaryDnsRegistrar: role.registrar | role.registerReserved,
  batchRegistrar: role.registrar | role.renew,
  /** Sepolia's deploy also gives its deployer the `upgrade` roles on both registries. */
  sepoliaUpgrade: role.upgrade | role.upgradeAdmin
} as const
