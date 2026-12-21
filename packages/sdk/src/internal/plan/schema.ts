import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { type Address as ViemAddress, type Hex as ViemHex, isAddress, isHex } from "viem"

import type * as Plan from "../../Plan.ts"
import * as PlanError from "../../PlanError.ts"

// Plans and their progress cross process boundaries as JSON (storage, a server preparing for a browser), so their
// shape is checked when read back. bigints are written as decimal strings.

const Address = Schema.String.pipe(
  Schema.refine((s): s is ViemAddress => isAddress(s, { strict: false }), { expected: "an address" })
)
const Hex = Schema.String.pipe(Schema.refine((s): s is ViemHex => isHex(s), { expected: "hex data" }))

const Call = Schema.Struct({ to: Address, data: Hex, value: Schema.BigInt })

const Step = Schema.Struct({
  id: Schema.String,
  description: Schema.String,
  calls: Schema.Array(Call),
  waitFor: Schema.optional(Schema.Struct({ seconds: Schema.BigInt, since: Schema.optional(Schema.BigInt) })),
  from: Schema.optional(Schema.Literal("signer")),
  gas: Schema.optional(Schema.BigInt),
  atomic: Schema.optional(Schema.Literal(true)),
  offchain: Schema.optional(Schema.Struct({
    url: Schema.String,
    domain: Schema.Struct({
      name: Schema.String,
      version: Schema.String,
      chainId: Schema.BigInt,
      verifyingContract: Address
    }),
    message: Schema.Struct({ data: Hex, sender: Address, expirationTimestamp: Schema.BigInt })
  })),
  preconditions: Schema.optional(
    Schema.Array(Schema.Struct({ description: Schema.String, to: Address, data: Hex, result: Hex }))
  )
})

// Codes a later version adds fail to decode here, as any other unknown shape does.
const warningCodes = [
  "RECORDS_MAY_REMAIN",
  "DEFAULT_PRIMARY_NAME_ETHEREUM_ONLY",
  "PRIMARY_NAME_ROUTED_TO_SIGNER",
  "RESOLVER_ROLES_PARTIAL",
  "RESOLVER_SHARING_UNCHECKED",
  "NAME_NORMALIZED",
  "COMMITMENT_RECOMMITTED",
  "NAME_ALREADY_RENEWED",
  "WRAPPER_TOKEN_STRANDED",
  "SUBNAMES_UNCHECKED",
  "REGISTRY_PARENT_UNSET",
  "REGISTRY_UPGRADE_AVAILABLE",
  "SUBREGISTRY_PARENT_UNCHANGED",
  "ROLES_RETAINED",
  "TRANSFER_UNSAFE",
  "RECORD_CONTROL_RETAINED",
  "ETH_ADDRESS_NOT_SET",
  "TOKEN_ID_REGENERATED",
  "ROLE_ADMIN_LOCKOUT",
  "NOT_ATOMIC",
  "RECORDS_AFTER_MIGRATION",
  "RECORDS_FROM_CUSTOM_RESOLVER",
  "RECORDS_NOT_COPIED",
  "RECORDS_MAY_BE_INCOMPLETE",
  "RECORDS_READ_ONLY",
  "MANAGER_NOT_PRESERVED",
  "SUBNAMES_NOT_RECREATED",
  "SUBNAMES_MIGRATE_SEPARATELY",
  "SUBNAME_EXPIRY_EXTENDED",
  "HCA_FUNDING",
  "HCA_WRAPPER_APPROVAL"
] as const satisfies ReadonlyArray<Plan.WarningCode>

const Requirement = Schema.Union([
  Schema.Struct({
    kind: Schema.Literal("balance"),
    amount: Schema.BigInt,
    token: Schema.optional(Address),
    account: Schema.optional(Address)
  }),
  Schema.Struct({ kind: Schema.Literal("approval"), token: Address, spender: Address, amount: Schema.BigInt })
])

const PlanSchema = Schema.Struct({
  id: Schema.String,
  operation: Schema.String,
  chainId: Schema.Number,
  account: Schema.optional(Address),
  steps: Schema.Array(Step),
  calls: Schema.Array(Call),
  requirements: Schema.Array(Requirement),
  warnings: Schema.Array(Schema.Struct({ code: Schema.Literals(warningCodes), message: Schema.String })),
  deploys: Schema.Array(
    Schema.Struct({ contract: Schema.Literals(["resolver", "registry", "hca"]), address: Address })
  ),
  fees: Schema.optional(
    Schema.Array(
      Schema.Struct({
        kind: Schema.Literals(["gas", "execution", "bridge"]),
        token: Schema.Union([Address, Schema.Literal("native")]),
        amount: Schema.BigInt,
        maximum: Schema.BigInt,
        sponsored: Schema.Boolean
      })
    )
  ),
  // Optional, so plans written before planners filled it still decode.
  touches: Schema.optional(Schema.Struct({ names: Schema.Array(Schema.String), addresses: Schema.Array(Address) }))
})

const ProgressSchema = Schema.Struct({
  plan: PlanSchema,
  status: Schema.Literals(["pending", "completed", "failed"]),
  submitted: Schema.Record(Schema.String, Schema.Array(Hex)),
  bundles: Schema.Record(Schema.String, Schema.String),
  references: Schema.Record(Schema.String, Schema.String),
  // Optional, so progress saved before Safe support still decodes.
  safeTransactions: Schema.optional(
    Schema.Record(Schema.String, Schema.Struct({ safeTxHash: Hex, fromBlock: Schema.BigInt }))
  ),
  error: Schema.optional(Schema.String),
  updatedAt: Schema.Number
})

const PlanJson = Schema.fromJsonString(Schema.toCodecJson(PlanSchema))
const ProgressJson = Schema.fromJsonString(Schema.toCodecJson(ProgressSchema))

const invalid = (cause: unknown) =>
  new PlanError.PlanError({ reason: new PlanError.PlanInvalid({ cause }), operation: "Plan.fromJson" })

/**
 * Whether a value has the shape of a plan.
 *
 * @internal
 */
export const isPlan: (u: unknown) => u is Plan.Plan = Schema.is(PlanSchema)

/**
 * A plan or its progress as JSON, bigints as decimal strings.
 *
 * @internal
 */
export const toJson = (value: Plan.Plan | Plan.Progress): string =>
  "plan" in value ? Schema.encodeSync(ProgressJson)(value) : Schema.encodeSync(PlanJson)(value)

/**
 * The plan `toJson` wrote, or `PlanInvalid`.
 *
 * @internal
 */
export const fromJson = (text: string): Result.Result<Plan.Plan, PlanError.PlanError> =>
  Result.mapError(Schema.decodeUnknownResult(PlanJson)(text), invalid)

/**
 * The progress `toJson` wrote, or `PlanInvalid`.
 *
 * @internal
 */
export const progressFromJson = (text: string): Result.Result<Plan.Progress, PlanError.PlanError> =>
  Result.mapError(Schema.decodeUnknownResult(ProgressJson)(text), invalid)
