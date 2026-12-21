import type { Address, Hex } from "viem"

import type * as Migration from "../../Migration.ts"
import type * as Plan from "../../Plan.ts"
import type * as Records from "../../Records.ts"
import type { Loaded } from "../name/load.ts"
import type { Parts } from "../name/parts.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * Everything the planner knows about one name after inspection.
 *
 * @internal
 */
export interface Inspection {
  readonly status: Migration.Status
  readonly loaded: Loaded
  readonly parts: Parts
  readonly node: Hex
  /** `getData` fuses: 0 for a name the NameWrapper has no data on. */
  readonly fuses: number
  /** `cannotUnwrap` is burned. */
  readonly locked: boolean
  /** `isEmancipatedChild(fuses)`, the contracts-v2 b3f3a9c rule. */
  readonly emancipated: boolean
  /** The holder of the token that moves. */
  readonly holder: Address | null
  /** The current resolver is one of ENS's public resolvers. */
  readonly publicResolver: boolean
  /** Labels below the `.eth` second-level name: 0 for a 2LD. */
  readonly depth: number
  readonly inGrace: boolean
}

/**
 * The kinds of migration steps, in the order the orchestrator sends them.
 *
 * @internal
 */
export type StepKind =
  | "delegate"
  | "setup"
  | "subnames"
  | "records"
  | "migrate"
  | "wrapped-subnames"
  | "records-after"
  | "undelegate"
  | "manager"

/**
 * One planner's share of a name's migration.
 *
 * @internal
 */
export interface Part {
  readonly kind: StepKind
  /** The name it belongs to: parts order by its depth. */
  readonly name: string
  readonly depth: number
  readonly calls: ReadonlyArray<Plan.Call>
  readonly from?: "signer" | undefined
}

/**
 * What the chain should hold for a name once its migration confirmed.
 *
 * @internal
 */
export interface Expectation {
  readonly name: string
  readonly owner: Address
  readonly resolver: Address | null
  readonly subregistry: Address | null
  readonly records: Records.Changes | undefined
  readonly subnames: ReadonlyArray<{ readonly name: string; readonly owner: Address }>
}

/**
 * What one planner adds to a migration.
 *
 * @internal
 */
export interface Contribution {
  readonly parts: ReadonlyArray<Part>
  readonly deploys: ReadonlyArray<Plan.Deployment>
  readonly warnings: ReadonlyArray<Plan.Warning>
  readonly leftBehind: ReadonlyArray<Migration.LeftBehind>
  /** Fields this planner fills in the name's expectation. */
  readonly expectation: Partial<Expectation>
}

/**
 * What every per-name planner gets.
 *
 * @internal
 */
export interface Context {
  readonly reader: Reader
  /** The account that holds the names and signs. */
  readonly signer: Address
  /** The account the calls run as: a route's account, else the signer. */
  readonly sender: Address
  /** A route sends the plan, so `sender` differs from `signer`. */
  readonly routed: boolean
  readonly options: Migration.migrate.Options
  /** Every name in the run, parent first. */
  readonly inspections: ReadonlyArray<Inspection>
}
