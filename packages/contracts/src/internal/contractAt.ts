import type { DeployedContract, Profile, V1, V2 } from "../deployments/types.ts"

// Lists of past builds name each entry for the role it played, not for the list.
const listRoles: { readonly [group: string]: string } = {
  legacyPublicResolvers: "publicResolver",
  frozenPublicResolvers: "publicResolver",
  extendedDnsResolvers: "extendedDnsResolver"
}

/**
 * Every address leaf of `value` with its key path, dropping array indices and a trailing `address` key, so a
 * `{ address, proxyLogic }` factory is named by its key and an earlier implementation by its role.
 */
const leaves = (
  value: unknown,
  path: ReadonlyArray<string>
): ReadonlyArray<readonly [string, ReadonlyArray<string>]> => {
  if (typeof value === "string") return value.startsWith("0x") ? [[value.toLowerCase(), path]] : []
  if (Array.isArray(value)) return value.flatMap((item) => leaves(item, path))
  if (typeof value !== "object" || value === null) return []

  return Object.entries(value).flatMap(([key, item]) => leaves(item, key === "address" ? path : [...path, key]))
}

const find = (deployment: V1 | V2 | undefined, address: string): DeployedContract | undefined => {
  if (deployment === undefined) return undefined

  for (const [group, value] of Object.entries(deployment)) {
    if (group === "capabilities" || group === "provenance") continue
    const match = leaves(value, []).find(([leaf]) => leaf === address)
    if (match === undefined) continue

    return {
      protocol: deployment.protocol,
      deployment: deployment.id,
      group,
      contract: listRoles[group] ?? match[1].join(".")
    }
  }

  return undefined
}

/**
 * The first role `address` plays in `profile`. ENSv2 comes first, so an address both deployments share, the public
 * Universal Resolver proxy, is described as ENSv2's. Within a deployment the groups are searched in declaration
 * order, so `contracts` wins over the factory and implementation tables that repeat its addresses.
 *
 * @internal
 */
export const contractAt = (profile: Profile, address: string): DeployedContract | null => {
  const lower = address.toLowerCase()

  return find(profile.v2, lower) ?? find(profile.v1, lower) ?? null
}
