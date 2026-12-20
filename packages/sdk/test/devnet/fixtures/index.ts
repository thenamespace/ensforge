import { accounts } from "./accounts.ts"
import { approvals } from "./approvals.ts"
import { contractNamer } from "./contractNamer.ts"
import { dns } from "./dns.ts"
import { dnsZones } from "./dnsZones.ts"
import { fallbackLoop } from "./fallbackLoop.ts"
import type { Fixture, L2Fixture } from "./Fixture.ts"
import { hierarchy } from "./hierarchy.ts"
import { migration } from "./migration.ts"
import { migrationRecords } from "./migrationRecords.ts"
import { migrationRuns } from "./migrationRuns.ts"
import { migrationSubnames } from "./migrationSubnames.ts"
import { namespaceNames } from "./namespaceNames.ts"
import { namespaceParents } from "./namespaceParents.ts"
import { namespaceRegistries } from "./namespaceRegistries.ts"
import { noExpiry } from "./noExpiry.ts"
import { offchainNames } from "./offchainNames.ts"
import { ownershipV1 } from "./ownershipV1.ts"
import { ownershipV2 } from "./ownershipV2.ts"
import { permissions } from "./permissions.ts"
import { primary } from "./primary.ts"
import { records } from "./records.ts"
import { registration } from "./registration.ts"
import { registries } from "./registries.ts"
import { resolvers } from "./resolvers.ts"
import { roles } from "./roles.ts"
import { subnames } from "./subnames.ts"
import { v2Registries } from "./v2Registries.ts"
import { wrapper } from "./wrapper.ts"
import { wrapperSubnames } from "./wrapperSubnames.ts"
import { wrapperWrites } from "./wrapperWrites.ts"

/**
 * Every fixture, in seeding order. Later fixtures may use names earlier ones register (`v1-plain.eth`,
 * `w-parent.eth`).
 *
 * @internal
 */
export const allFixtures: ReadonlyArray<Fixture> = [
  ...ownershipV1,
  ...wrapper,
  ...wrapperSubnames,
  ...wrapperWrites,
  ...ownershipV2,
  ...v2Registries,
  ...registries,
  ...roles,
  ...resolvers,
  ...records,
  ...primary,
  ...contractNamer,
  ...hierarchy,
  ...dns,
  ...dnsZones,
  ...registration,
  ...migration,
  ...migrationRuns,
  ...migrationRecords,
  ...migrationSubnames,
  ...subnames,
  ...accounts,
  ...permissions,
  ...namespaceParents,
  ...offchainNames,
  ...fallbackLoop,
  ...noExpiry
]

/**
 * Every fixture on the L2 chains, in seeding order.
 *
 * @internal
 */
export const allL2Fixtures: ReadonlyArray<L2Fixture> = [...namespaceNames, ...namespaceRegistries, ...approvals]
