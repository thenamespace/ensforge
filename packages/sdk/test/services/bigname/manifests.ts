import type { ensV1 } from "@ensforge/testing/internal/modules/ensV1/module"
import type { ensV2 } from "@ensforge/testing/internal/modules/ensV2/module"
import type { SetupModule } from "devnet/effect"
import * as Str from "effect/String"
import type { Address } from "viem"

type Outputs = SetupModule.Outputs<[typeof ensV1.ref, typeof ensV2.ref]>

/**
 * The devnet contract of each role or root bigname's mainnet ENS manifests declare, keyed `<family>:<role>`. Roles
 * missing here keep their mainnet address: the devnet places the older public resolvers and the old registry there,
 * and leaves the rest without code.
 *
 * @internal
 */
export const devnetRoles = (l1: { readonly ensV1: Outputs["ensV1"]; readonly ensV2: Outputs["ensV2"] }) => {
  const { ensV1: v1, ensV2: v2 } = l1

  return {
    "ens_execution:universal_resolver": v2.universalResolver.address,
    "ens_execution:universal_resolver_managed": v2.managedUniversalResolverProxy.address,
    "ens_execution:universal_resolver_implementation": v2.universalResolverImplementation.address,
    "ens_v1_registrar_l1:ETHRegistrar": v1.baseRegistrar.address,
    "ens_v1_registrar_l1:registrar": v1.baseRegistrar.address,
    "ens_v1_registrar_l1:legacy_registrar_controller": v1.legacyEthRegistrarController.address,
    "ens_v1_registrar_l1:wrapped_registrar_controller": v1.wrappedEthRegistrarController.address,
    "ens_v1_registrar_l1:unwrapped_registrar_controller": v1.ethRegistrarController.address,
    "ens_v1_registry_l1:ENSRegistry": v1.registry.address,
    "ens_v1_registry_l1:registry": v1.registry.address,
    "ens_v1_registry_l1:registry_old": v1.legacy.registry.address,
    "ens_v1_resolver_l1:public_resolver": v1.publicResolver.address,
    "ens_v1_reverse_l1:reverse_registrar": v1.reverseRegistrar.address,
    "ens_v1_reverse_l1:default_reverse_registrar": v1.defaultReverseRegistrar.address,
    "ens_v1_wrapper_l1:name_wrapper": v1.nameWrapper.address,
    "ens_v2_migration_l1:ens_v1_name_wrapper": v1.nameWrapper.address,
    "ens_v2_migration_l1:ens_v1_base_registrar": v1.baseRegistrar.address,
    "ens_v2_migration_l1:unlocked_migration_controller": v2.unlockedMigrationController.address,
    "ens_v2_migration_l1:locked_migration_controller": v2.lockedMigrationController.address,
    "ens_v2_migration_l1:graveyard": v2.graveyard.address,
    "ens_v2_migration_l1:ens_v1_renewal_bridge": v2.ethRenewerV1.address,
    "ens_v2_migration_l1:verifiable_factory": v2.verifiableFactory.address,
    "ens_v2_migration_l1:migration_helper": v2.migrationHelper.address,
    "ens_v2_migration_l1:wrapper_registry_implementation": v2.wrapperRegistryImplementation.address,
    "ens_v2_migration_l1:user_registry_implementation": v2.userRegistryImplementation.address,
    "ens_v2_migration_l1:batch_registrar": v2.batchRegistrar.address,
    "ens_v2_registrar_l1:ETHRegistrar": v2.ethRegistrar.address,
    "ens_v2_registrar_l1:registrar": v2.ethRegistrar.address,
    "ens_v2_registry_l1:ETHRegistry": v2.ethRegistry.address,
    "ens_v2_registry_l1:registry": v2.ethRegistry.address,
    "ens_v2_resolver_l1:permissioned_resolver": v2.permissionedResolverImplementation.address,
    "ens_v2_resolver_l1:ens_v1_registry": v1.registry.address,
    "ens_v2_resolver_l1:ensv1_mirror_resolver": v2.ensV1Resolver.address,
    "ens_v2_resolver_l1:public_resolver_v2": v2.publicResolver.address,
    "ens_v2_resolver_l1:ensv2_resolver": v2.ensV2Resolver.address,
    "ens_v2_root_l1:RootRegistry": v2.rootRegistry.address,
    "ens_v2_root_l1:root_registry": v2.rootRegistry.address
  } satisfies Readonly<Record<string, Address>>
}

const addressPattern = "0x[0-9a-fA-F]{40}"

/** Every `(role or root name, address)` a manifest declares. */
const declaredAddresses = (manifest: string): Array<readonly [string, string]> => {
  const found: Array<readonly [string, string]> = []

  // Inline tables, e.g. `resolver_implementations = [ { role = "…", address = "0x…", … } ]`.
  for (
    const [, role = "", address = ""] of manifest.matchAll(
      new RegExp(`role = "([^"]+)", address = "(${addressPattern})"`, "g")
    )
  ) {
    found.push([role, address])
  }

  for (const block of Str.split(manifest, /^\[/m)) {
    if (Str.startsWith("correlation_addresses]")(block)) {
      for (const [, key = "", address = ""] of block.matchAll(new RegExp(`^(\\w+) = "(${addressPattern})"`, "gm"))) {
        found.push([key, address])
      }
      continue
    }

    const label = /^(?:role|name) = "([^"]+)"/m.exec(block)?.[1]
    const address = new RegExp(`^address = "(${addressPattern})"`, "m").exec(block)?.[1]
    if (label !== undefined && address !== undefined) found.push([label, address])
  }

  const implementation = new RegExp(`^universal_resolver_implementations = \\["(${addressPattern})"\\]`, "m").exec(
    manifest
  )?.[1]
  if (implementation !== undefined) found.push(["universal_resolver_implementation", implementation])

  return found
}

/**
 * Rewrites bigname's mainnet ENS manifests (`path → text`, paths `<family>/v<n>.toml`) for the devnet: each address a
 * role declares becomes the devnet contract of that role (`roles`, keyed `<family>:<role>`), and indexing starts at
 * block 0. Everything else (ABIs, discovery rules, capability flags) is kept verbatim. Throws when one mainnet address
 * would become two devnet addresses.
 *
 * @internal
 */
export const rewriteManifests = (
  manifests: ReadonlyMap<string, string>,
  roles: Readonly<Record<string, Address>>
): Map<string, string> => {
  const replacement = new Map<string, Address>()
  for (const [path, text] of manifests) {
    const family = Str.split(path, "/")[0] ?? ""
    for (const [label, address] of declaredAddresses(text)) {
      const target = roles[`${family}:${label}`]
      if (target === undefined) continue

      const previous = replacement.get(Str.toLowerCase(address))
      if (previous !== undefined && Str.toLowerCase(previous) !== Str.toLowerCase(target)) {
        throw new Error(`${address} is ${previous} and ${target} in the devnet manifests (${path})`)
      }
      replacement.set(Str.toLowerCase(address), target)
    }
  }

  const rewritten = new Map<string, string>()
  for (const [path, text] of manifests) {
    const addresses = text.replace(
      new RegExp(addressPattern, "g"),
      (address) => replacement.get(Str.toLowerCase(address)) ?? address
    )
    rewritten.set(path, Str.replace(addresses, /start_block = \d+/g, "start_block = 0"))
  }

  return rewritten
}
