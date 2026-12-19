import { accounts } from "./accounts.ts"
import { dns } from "./dns.ts"
import type { Fixture } from "./Fixture.ts"
import { hierarchy } from "./hierarchy.ts"
import { migration } from "./migration.ts"
import { ownershipV1 } from "./ownershipV1.ts"
import { ownershipV2 } from "./ownershipV2.ts"
import { primary } from "./primary.ts"
import { records } from "./records.ts"
import { registration } from "./registration.ts"
import { resolvers } from "./resolvers.ts"
import { v2Registries } from "./v2Registries.ts"
import { wrapper } from "./wrapper.ts"
import { wrapperSubnames } from "./wrapperSubnames.ts"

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
  ...ownershipV2,
  ...v2Registries,
  ...resolvers,
  ...records,
  ...primary,
  ...hierarchy,
  ...dns,
  ...registration,
  ...migration,
  ...accounts
]
