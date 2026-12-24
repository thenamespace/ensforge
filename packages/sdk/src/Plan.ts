/**
 * Write plans: the transactions a write sends, step by step, as plain data you can inspect, merge, store and send
 * later.
 *
 * @stability stable
 * @since 1.3.0
 */
import * as Result from "effect/Result"
import type { Address, Hex } from "viem"

import type * as Approval from "./Approval.ts"
import type * as ContentHash from "./ContentHash.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as EnsforgeError from "./EnsforgeError.ts"
import * as internal from "./internal/plan/plan.ts"
import * as schema from "./internal/plan/schema.ts"
import * as storage from "./internal/plan/storage.ts"
import * as previewing from "./internal/preview/preview.ts"
import { run } from "./internal/run.ts"
import type * as Name from "./Name.ts"
import type * as PlanError from "./PlanError.ts"
import type * as Records from "./Records.ts"
import type * as Role from "./Role.ts"
import type * as Wrapper from "./Wrapper.ts"

/**
 * The transactions a write sends, grouped into steps, with what they need and what they cost.
 *
 * **Details**
 *
 * A plan is plain data. `Plan.toJson` and `Plan.fromJson` move it between processes, such as a server that prepares
 * and a browser that signs.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Plan {
  /** A random id, under which `Plan.Storage` keeps the plan's progress. */
  readonly id: string
  /** The public function that prepared it, such as `"Records.set"`; merged plans join theirs with `+`. */
  readonly operation: string
  /** The chain its calls are sent on. */
  readonly chainId: number
  /** The account it was prepared for, or `undefined` when any account may send it. */
  readonly account?: Address | undefined
  readonly steps: ReadonlyArray<Step>
  /** Every step's calls, in order. */
  readonly calls: ReadonlyArray<Call>
  readonly requirements: ReadonlyArray<Requirement>
  readonly warnings: ReadonlyArray<Warning>
  /** Contracts the plan deploys, at the addresses they get. */
  readonly deploys: ReadonlyArray<Deployment>
  readonly fees?: ReadonlyArray<Fee> | undefined
  /** What sending the plan changes: names whose records, resolver or owner change, and addresses whose primary name does. */
  readonly touches?: Touches | undefined
}

/**
 * What a plan changes, so caches of those names and addresses can be dropped once it is sent.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Touches {
  readonly names: ReadonlyArray<string>
  readonly addresses: ReadonlyArray<Address>
}

/**
 * One contract call.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Call {
  readonly to: Address
  readonly data: Hex
  /** Wei sent with the call. */
  readonly value: bigint
}

/**
 * Calls sent together: in one transaction each, or in one batch when the wallet supports it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Step {
  /** Unique within the plan. */
  readonly id: string
  /** What the step does, for a progress display. */
  readonly description: string
  readonly calls: ReadonlyArray<Call>
  /** Chain time the step waits for before it is sent, such as a registration's commitment age. */
  readonly waitFor?: {
    readonly seconds: bigint
    /** The block timestamp the wait counts from; the previous step's confirmation when unset. */
    readonly since?: bigint | undefined
  } | undefined
  /** `"signer"` when the step must be sent by the signer itself, not by a route acting for it. */
  readonly from?: "signer" | undefined
  /** A gas limit for the step's transaction, when the planner knows better than an estimate. */
  readonly gas?: bigint | undefined
  /**
   * `true` when the step's calls must land together, because the state between them must never be mined alone: it
   * is sent as one atomic EIP-5792 bundle, or through a route. A wallet without atomic bundles fails before sending.
   */
  readonly atomic?: true | undefined
  /** A write the resolver's gateway takes instead of a transaction (ERC-7884). Such a step has no calls. */
  readonly offchain?: OffchainWrite | undefined
  /** Reads the step was planned against. Sending checks them right before the step, and fails if one changed. */
  readonly preconditions?: ReadonlyArray<Precondition> | undefined
}

/**
 * A read a step was planned against: `data` called on `to`, on the plan's chain, returned `result`.
 *
 * **Details**
 *
 * Sending runs the read right before the step and fails with `PlanError` (`PlanStale`) when it returns something
 * else, such as a subregistry another account attached after the plan was prepared. A step submitted before a resume
 * is not checked again.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Precondition {
  /** What the read checks, for the `PlanStale` error. */
  readonly description: string
  readonly to: Address
  readonly data: Hex
  /** The return data the step needs. */
  readonly result: Hex
}

/**
 * A record write an ERC-7884 resolver hands to its gateway: the signer signs `message` over `domain` (EIP-712), and
 * the step POSTs it to `url`.
 *
 * **Details**
 *
 * `domain` and `message` are what the resolver reverted with (`OperationHandledOffchain`) when the plan was
 * prepared. Sending asks the resolver again, so the signed message never expires before it is sent.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface OffchainWrite {
  /** The gateway the write is POSTed to: the resolver's URL without its `/{sender}/{data}.json` suffix. */
  readonly url: string
  readonly domain: {
    readonly name: string
    readonly version: string
    readonly chainId: bigint
    readonly verifyingContract: Address
  }
  readonly message: {
    /** The resolver call the gateway applies, such as `setText`. */
    readonly data: Hex
    readonly sender: Address
    readonly expirationTimestamp: bigint
  }
}

/**
 * What the sender needs before the plan can succeed: a balance, or a token approval.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Requirement =
  | {
    readonly kind: "balance"
    readonly amount: bigint
    /** The ERC-20 token, or ETH when unset. */
    readonly token?: Address | undefined
    /** Whose balance; the sender's when unset. */
    readonly account?: Address | undefined
  }
  | { readonly kind: "approval"; readonly token: Address; readonly spender: Address; readonly amount: bigint }

/**
 * Something the sender should know before sending, such as a name that expires soon.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Warning {
  readonly code: WarningCode
  readonly message: string
}

/**
 * The codes of `Plan.Warning`.
 *
 * **Details**
 *
 * - `RECORDS_MAY_REMAIN`: the resolver cannot clear every record, so some may stay.
 * - `DEFAULT_PRIMARY_NAME_ETHEREUM_ONLY`: the name has only an Ethereum address, so it is the primary name on Ethereum
 *   alone; set its default EVM address for other chains.
 * - `PRIMARY_NAME_ROUTED_TO_SIGNER`: a route cannot set this primary name, so the signer sends that step.
 * - `RESOLVER_ROLES_PARTIAL`: the account holds only some of the resolver's roles.
 * - `RESOLVER_SHARING_UNCHECKED`: ensforge could not check whether other names share the resolver.
 * - `NAME_NORMALIZED`: normalization changed a name, and the plan writes the normalized one.
 * - `COMMITMENT_RECOMMITTED`: a registration's earlier commitment expired, so the plan commits again.
 * - `NAME_ALREADY_RENEWED`: a name already expires at or after the renewal's `until`, so it is not renewed.
 * - `WRAPPER_TOKEN_STRANDED`: the parent rewrites a wrapped subname in the registry, so its NameWrapper token stays
 *   with its holder and controls nothing.
 * - `SUBNAMES_UNCHECKED`: no indexer is configured, so ensforge could not check the name for subnames.
 * - `REGISTRY_PARENT_UNSET`: the registry is attached without `setParent`, because the name's label is unknown.
 * - `REGISTRY_UPGRADE_AVAILABLE`: the registry runs an older implementation than the deployment's latest.
 * - `SUBREGISTRY_PARENT_UNCHANGED`: a replaced registry's subnames keep registries that still name it as their parent.
 * - `ROLES_RETAINED`: other accounts keep roles on a transferred ENSv2 name.
 * - `TRANSFER_UNSAFE`: an ENSv2 transfer uses `unsafeTransfer`, because the registry refuses a safe one; the message
 *   says why.
 * - `RECORD_CONTROL_RETAINED`: the sender keeps its roles on a transferred name's resolver.
 * - `ETH_ADDRESS_NOT_SET`: a transfer with `setEthAddress` cannot write the recipient's ETH address; the message says
 *   why.
 * - `TOKEN_ID_REGENERATED`: the role change gives the ENSv2 name's token a new id; read it again afterwards.
 * - `ROLE_ADMIN_LOCKOUT`: the revoke removes the last holder of admin roles that no one could grant again.
 * - `NOT_ATOMIC`: a migration's steps after the irreversible transfer are separate transactions; an interrupted one
 *   is finished with `Write.resume` or `resume: true`.
 * - `RECORDS_AFTER_MIGRATION`: a migration copies records to PublicResolverV2 after the irreversible transfer.
 * - `RECORDS_FROM_CUSTOM_RESOLVER`: a migration copies records read from a resolver that is not one of ENS's public
 *   resolvers; check the new profile.
 * - `RECORDS_NOT_COPIED`: a migration or resolver change leaves some records on the name's old resolver, which the
 *   message lists, or the name's first own record hides the default ones of its PermissionedResolver.
 * - `RECORDS_MAY_BE_INCOMPLETE`: a migration or resolver change could not list every record of the name, so the copy
 *   may miss some.
 * - `RECORDS_READ_ONLY`: a migrated name keeps its ENSv1 public resolver, whose records nobody can change any more.
 * - `MANAGER_NOT_PRESERVED`: a migration cannot grant the name's ENSv1 manager its roles; the message says why.
 * - `SUBNAMES_NOT_RECREATED`: a migration does not carry a name's subnames over: none are listed and no indexer found
 *   them.
 * - `SUBNAMES_MIGRATE_SEPARATELY`: an emancipated wrapped subname is not recreated: its holder migrates it.
 * - `SUBNAME_EXPIRY_EXTENDED`: a recreated subname's NameWrapper expiry has passed, so it gets none on ENSv2.
 * - `HCA_FUNDING`: tokens move from the owner's wallet to the HCA to pay for the write.
 * - `HCA_WRAPPER_APPROVAL`: the HCA becomes the owner's NameWrapper operator, which lasts after the write.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type WarningCode =
  | "RECORDS_MAY_REMAIN"
  | "DEFAULT_PRIMARY_NAME_ETHEREUM_ONLY"
  | "PRIMARY_NAME_ROUTED_TO_SIGNER"
  | "RESOLVER_ROLES_PARTIAL"
  | "RESOLVER_SHARING_UNCHECKED"
  | "NAME_NORMALIZED"
  | "COMMITMENT_RECOMMITTED"
  | "NAME_ALREADY_RENEWED"
  | "WRAPPER_TOKEN_STRANDED"
  | "SUBNAMES_UNCHECKED"
  | "REGISTRY_PARENT_UNSET"
  | "REGISTRY_UPGRADE_AVAILABLE"
  | "SUBREGISTRY_PARENT_UNCHANGED"
  | "ROLES_RETAINED"
  | "TRANSFER_UNSAFE"
  | "RECORD_CONTROL_RETAINED"
  | "ETH_ADDRESS_NOT_SET"
  | "TOKEN_ID_REGENERATED"
  | "ROLE_ADMIN_LOCKOUT"
  | "NOT_ATOMIC"
  | "RECORDS_AFTER_MIGRATION"
  | "RECORDS_FROM_CUSTOM_RESOLVER"
  | "RECORDS_NOT_COPIED"
  | "RECORDS_MAY_BE_INCOMPLETE"
  | "RECORDS_READ_ONLY"
  | "MANAGER_NOT_PRESERVED"
  | "SUBNAMES_NOT_RECREATED"
  | "SUBNAMES_MIGRATE_SEPARATELY"
  | "SUBNAME_EXPIRY_EXTENDED"
  | "HCA_FUNDING"
  | "HCA_WRAPPER_APPROVAL"

/**
 * A cost of sending the plan, beyond the calls' own values.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Fee {
  readonly kind: "gas" | "execution" | "bridge"
  readonly token: Address | "native"
  readonly amount: bigint
  readonly maximum: bigint
  /** Whether a paymaster or relayer pays it. */
  readonly sponsored: boolean
}

/**
 * A contract the plan deploys.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Deployment {
  /** `hca`: the signer's HCA, which `Hca.deploy` and HCA routes deploy. */
  readonly contract: "resolver" | "registry" | "hca"
  readonly address: Address
}

/**
 * How far a sent plan got: the steps submitted, with their transaction hashes, and how it ended.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Progress {
  readonly plan: Plan
  readonly status: "pending" | "completed" | "failed"
  /** Transaction hashes by step id; none for an off-chain step the gateway took. */
  readonly submitted: Readonly<Record<string, ReadonlyArray<Hex>>>
  /** Wallet batch ids (EIP-5792) by step id. */
  readonly bundles: Readonly<Record<string, string>>
  /** What a route (`Write.via`) returned for each step it sent, by step id. */
  readonly references: Readonly<Record<string, string>>
  /**
   * The Safe transactions sent for each step whose owners had not executed them yet, by step id: the `safeTxHash` they
   * sign, and the block its execution is looked for from. A step leaves this once its execution is found.
   */
  readonly safeTransactions?:
    | Readonly<Record<string, { readonly safeTxHash: Hex; readonly fromBlock: bigint }>>
    | undefined
  /** The failure's message, when `status` is `"failed"`. */
  readonly error?: string | undefined
  /** When the progress last changed, in milliseconds since the epoch. */
  readonly updatedAt: number
}

/**
 * The outcome of simulating every step of a plan, without sending it.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Simulation {
  /** Whether every step would succeed. */
  readonly ok: boolean
  readonly plan: Plan
  readonly steps: ReadonlyArray<{
    readonly id: string
    readonly ok: boolean
    /** Why the step would fail. */
    readonly error?: EnsforgeError.EnsforgeError | undefined
  }>
}

/**
 * The gas and value sending a plan takes.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Estimate {
  readonly plan: Plan
  /**
   * Gas for the steps before the first wait, with ensforge's headroom added. Later steps, such as a registration's
   * reveal, cannot be estimated until the wait is over.
   */
  readonly gas: bigint
  /** Wei the calls send. */
  readonly value: bigint
}

/**
 * What sending a plan would change, read before and after simulating it: `Plan.preview`'s answer.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Preview {
  readonly plan: Plan
  /** The block the plan was simulated on top of. */
  readonly blockNumber: bigint
  /**
   * Every value the plan changes: name by name in the order the plan touches them, then primary names, then operator
   * approvals.
   */
  readonly changes: ReadonlyArray<Change>
  /**
   * The steps a resolver's gateway applies instead of a transaction (ERC-7884). They cannot be simulated, so what they
   * change is not in `changes`.
   */
  readonly offchain: ReadonlyArray<OffchainChange>
}

/**
 * A record write a plan hands to a resolver's gateway, which `Plan.preview` cannot simulate.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface OffchainChange {
  /** The step's id. */
  readonly step: string
  readonly description: string
  /** The gateway that applies it. */
  readonly url: string
  /** The resolver call the gateway applies, such as `setText`. */
  readonly data: Hex
}

/**
 * One value a plan changes: a field of a name, one of its records, roles or token approval, an address's primary
 * name, or an operator approval.
 *
 * **Details**
 *
 * `field` tells them apart, and the fields that say which record or account it is (`key`, `coinType`, `account`, ...)
 * come with it. `before` and `after` are what reads such as `Name.get`, `Records.get`, `Wrapper.getFuses` and
 * `PrimaryName.get` answer before and after the plan.
 *
 * - `status`, `owner`, `manager`, `registrant`, `resolver`, `subregistry`, `expiry`, `wrapped`, `migrated`: the fields
 *   of `Name.State`.
 * - `fuses`: the burned NameWrapper fuses.
 * - `roles`: an account's ENSv2 registry roles on the name.
 * - `tokenApproval`: the account approved for an ENSv1 name's token, as `Approval.getToken` reads it: the NameWrapper
 *   token of a wrapped name, the BaseRegistrar token of an unwrapped `.eth` second-level name. Wrapping or unwrapping
 *   compares the old token's approval with the new one's.
 * - `delegate`: whether `delegate` may set the records `owner` keeps for the name on `resolver`, a PublicResolver
 *   (`isApprovedFor`), as `Approval.getDelegate` reads it.
 * - `text`, `address`, `contentHash`, `abi`, `pubkey`, `nameRecord`, `interface`, `data`: a record, as `Records.get`
 *   reads it.
 * - `recordsCleared`: the resolver cleared every record of the name. Records the plan sets again show as changes of
 *   their own.
 * - `primaryName`: an address's primary name on Ethereum.
 * - `operator`: whether `operator` may act for everything `owner` holds on `contract` (`isApprovedForAll`), as
 *   `Approval.getOperator` reads it: the ENSv1 registry, the BaseRegistrar or the NameWrapper by name, any other
 *   contract, such as an ENSv2 registry, by address. It names no name: an operator acts for all of the owner's names
 *   there.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Change =
  | NameChange<"status", Name.Status>
  | NameChange<"owner" | "manager" | "registrant" | "resolver" | "subregistry", Address | null>
  | NameChange<"expiry", bigint | null>
  | NameChange<"wrapped" | "migrated", boolean>
  | NameChange<"fuses", ReadonlyArray<Wrapper.Fuse>>
  | NameChange<"roles", ReadonlyArray<Role.RegistryName>> & { readonly account: Address }
  | NameChange<"tokenApproval", Address | null>
  | NameChange<"delegate", boolean> & {
    readonly resolver: Address
    readonly owner: Address
    readonly delegate: Address
  }
  | NameChange<"text", string | null> & { readonly key: string }
  | NameChange<"address", string | null> & { readonly coinType: bigint }
  | NameChange<"contentHash", ContentHash.Decoded | null>
  | NameChange<"abi", Records.AbiRecord | null>
  | NameChange<"pubkey", { readonly x: Hex; readonly y: Hex } | null>
  | NameChange<"nameRecord", string | null>
  | NameChange<"interface", Address | null> & { readonly interfaceId: Hex }
  | NameChange<"data", Hex | null> & { readonly key: string }
  | { readonly field: "recordsCleared"; readonly name: string }
  | {
    readonly field: "primaryName"
    readonly address: Address
    readonly before: string | null
    readonly after: string | null
  }
  | {
    readonly field: "operator"
    readonly contract: Approval.Contract
    readonly owner: Address
    readonly operator: Address
    readonly before: boolean
    readonly after: boolean
  }

/**
 * A change of one field of a name, from `before` to `after`.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface NameChange<F extends string, A> {
  readonly field: F
  readonly name: string
  readonly before: A
  readonly after: A
}

/**
 * Where sent plans keep their progress, so a write interrupted by a reload resumes instead of sending twice.
 *
 * **Details**
 *
 * A Promise interface, so any store fits: `localStorage`, a `fetch` API, a database client. Sending saves progress
 * best effort: a store that fails never fails the write.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface Storage {
  readonly get: (id: string) => Promise<Progress | undefined>
  readonly set: (progress: Progress) => Promise<void>
  readonly delete: (id: string) => Promise<void>
  readonly list: () => Promise<ReadonlyArray<Progress>>
}

/**
 * Checks whether a value has the shape of a plan.
 *
 * @stability stable
 * @category guards
 * @since 1.3.0
 */
export const isPlan: (u: unknown) => u is Plan = schema.isPlan

/**
 * Merges plans into one that sends them in order, so a wallet can batch them.
 *
 * **Details**
 *
 * Step ids are prefixed with the plan's position (`"0.commit"`), and `operation` joins the plans' operations with
 * `+`. The merged plan has a new id.
 *
 * **Gotchas**
 *
 * - Fails with `PlanError` (`PlanChainMismatch`) when the plans are for different chains.
 * - Fails with `PlanError` (`PlanAccountMismatch`) when they are for different accounts.
 * - Fails with `PlanError` (`PlanStale`) when two plans set the same name's subregistry, as two `Subname.create` plans
 *   do under an ENSv2 parent without one: the second would undo the first. `Write.prepare` with both writes in one
 *   array plans them together.
 * - Plans are merged as they are: each was made for the chain's state when it was prepared, and does not see what the
 *   plans before it change. A `Records.set` plan merged after a `Resolver.set` plan for the same name still writes to
 *   the old resolver. Pass such writes to `Write.send` or `Write.prepare` in one array instead.
 *
 * **Example** (Merging two plans)
 *
 * ```ts import.meta.vitest
 * import { Plan } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const plan = (operation: string): Plan.Plan => ({
 *   id: operation,
 *   operation,
 *   chainId: 1,
 *   steps: [{ id: "set", description: operation, calls: [] }],
 *   calls: [],
 *   requirements: [],
 *   warnings: [],
 *   deploys: []
 * })
 *
 * const merged = Result.getOrThrow(Plan.merge([plan("Records.set"), plan("Name.transfer")]))
 *
 * merged.operation // => "Records.set+Name.transfer"
 * merged.steps.map((step) => step.id) // => ["0.set", "1.set"]
 * Result.isFailure(Plan.merge([plan("Records.set"), { ...plan("Name.transfer"), chainId: 10 }])) // => true
 * ```
 *
 * @see mergeUnsafe
 * @stability stable
 * @category combinators
 * @since 1.3.0
 */
export const merge = (plans: readonly [Plan, ...ReadonlyArray<Plan>]): Result.Result<Plan, PlanError.PlanError> =>
  internal.merge(plans)

/**
 * Merges plans into one that sends them in order, throwing when they cannot be merged.
 *
 * **Gotchas**
 *
 * - Throws `PlanError` (`PlanChainMismatch`) when the plans are for different chains.
 * - Throws `PlanError` (`PlanAccountMismatch`) when they are for different accounts.
 * - Throws `PlanError` (`PlanStale`) when two plans set the same name's subregistry.
 * - Plans are merged as they are, so a later one does not see what an earlier one changes; see `merge`.
 *
 * **Example** (Merging two plans)
 *
 * ```ts import.meta.vitest
 * import { Plan } from "@ensforge/sdk"
 *
 * const plan = (operation: string): Plan.Plan => ({
 *   id: operation,
 *   operation,
 *   chainId: 1,
 *   steps: [{ id: "set", description: operation, calls: [] }],
 *   calls: [],
 *   requirements: [],
 *   warnings: [],
 *   deploys: []
 * })
 *
 * Plan.mergeUnsafe([plan("Records.set"), plan("Name.transfer")]).operation // => "Records.set+Name.transfer"
 * ```
 *
 * @see merge
 * @stability stable
 * @category combinators
 * @since 1.3.0
 */
export const mergeUnsafe = (plans: readonly [Plan, ...ReadonlyArray<Plan>]): Plan => Result.getOrThrow(merge(plans))

/**
 * Writes a plan or its progress as JSON, bigints as decimal strings.
 *
 * **Example** (A plan as JSON)
 *
 * ```ts import.meta.vitest
 * import { Plan } from "@ensforge/sdk"
 *
 * const plan: Plan.Plan = {
 *   id: "p1",
 *   operation: "Records.set",
 *   chainId: 1,
 *   steps: [],
 *   calls: [],
 *   requirements: [{ kind: "balance", amount: 10n }],
 *   warnings: [],
 *   deploys: []
 * }
 *
 * Plan.fromJsonUnsafe(Plan.toJson(plan)).requirements // => [{ kind: "balance", amount: 10n }]
 * ```
 *
 * @stability stable
 * @category encoding
 * @since 1.3.0
 */
export const toJson: (value: Plan | Progress) => string = schema.toJson

/**
 * Reads a plan `Plan.toJson` wrote, checking its shape.
 *
 * **Gotchas**
 *
 * - Fails with `PlanError` (`PlanInvalid`) when the text is not a plan.
 *
 * **Example** (Reading a stored plan)
 *
 * ```ts import.meta.vitest
 * import { Plan } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * const plan: Plan.Plan = {
 *   id: "p1",
 *   operation: "Records.set",
 *   chainId: 1,
 *   steps: [],
 *   calls: [],
 *   requirements: [],
 *   warnings: [],
 *   deploys: []
 * }
 *
 * Result.getOrThrow(Plan.fromJson(Plan.toJson(plan))).operation // => "Records.set"
 * Result.isFailure(Plan.fromJson("{}")) // => true
 * ```
 *
 * @see fromJsonUnsafe
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const fromJson: (text: string) => Result.Result<Plan, PlanError.PlanError> = schema.fromJson

/**
 * Reads a plan `Plan.toJson` wrote, throwing when the text is not one.
 *
 * **Gotchas**
 *
 * - Throws `PlanError` (`PlanInvalid`) when the text is not a plan.
 *
 * @see fromJson
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const fromJsonUnsafe = (text: string): Plan => Result.getOrThrow(fromJson(text))

/**
 * Reads progress `Plan.toJson` wrote, checking its shape.
 *
 * **Gotchas**
 *
 * - Fails with `PlanError` (`PlanInvalid`) when the text is not a plan's progress.
 *
 * **Example** (Rejecting text that is not progress)
 *
 * ```ts import.meta.vitest
 * import { Plan } from "@ensforge/sdk"
 * import { Result } from "effect"
 *
 * Result.isFailure(Plan.progressFromJson("{}")) // => true
 * ```
 *
 * @see progressFromJsonUnsafe
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const progressFromJson: (text: string) => Result.Result<Progress, PlanError.PlanError> = schema.progressFromJson

/**
 * Reads progress `Plan.toJson` wrote, throwing when the text is not a plan's progress.
 *
 * **Gotchas**
 *
 * - Throws `PlanError` (`PlanInvalid`) when the text is not a plan's progress.
 *
 * @see progressFromJson
 * @stability stable
 * @category decoding
 * @since 1.3.0
 */
export const progressFromJsonUnsafe = (text: string): Progress => Result.getOrThrow(progressFromJson(text))

/**
 * Keeps progress in memory, for one process: the default storage.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const memoryStorage: () => Storage = storage.memoryStorage

/**
 * Keeps progress in the browser's `localStorage`, under one key, so a write resumes after a reload.
 *
 * **Details**
 *
 * Every method rejects where `localStorage` is unavailable, such as Node without a storage file.
 *
 * @stability stable
 * @category constructors
 * @since 1.3.0
 */
export const localStorage = (key: string = "ensforge:plans"): Storage => storage.localStorage(key)

/**
 * Shows what sending a plan would change, before anyone signs it: for each name it touches, the owner, manager,
 * resolver, expiry, fuses, roles, token approval and records before and after, the primary names of the addresses it
 * touches, and the operator approvals it sets.
 *
 * **Details**
 *
 * - The plan's calls are simulated with `eth_simulateV1` on top of the latest block, in order, a new block after each
 *   wait (a registration's commitment age). The names are then read twice, at the latest block and after the
 *   simulated ones, with the same reads as `Name.get`, `Records.get`, `Wrapper.getFuses` and `PrimaryName.get`. Only
 *   values that differ are returned.
 * - The plan runs as `account`, else the client's signer, else the plan's account, as `Write.simulate` runs it. A plan
 *   prepared with a route (`Write.prepare(ens, write, { via })`) is simulated as the route rewrote it, such as the
 *   signer's calls through its HCA.
 * - The records compared are those the simulated calls emit events for. Roles come from the ENSv2 registry's role
 *   events, operator approvals from `ApprovalForAll` events on any contract. An ENSv1 name's token approval is read
 *   when an `Approval` event names its token or the token changes hands.
 * - Off-chain steps (ERC-7884) are listed in `offchain`, not simulated.
 * - Fails with `ChainError` (`SimulationUnsupported`) when the RPC lacks `eth_simulateV1` or ignores its block times,
 *   and with the error of the first call that would revert, as `Write.simulate` reports it.
 *
 * **Gotchas**
 *
 * - The names compared are the plan's `touches` and those its events spell. A plan from `Write.fromCalls` without
 *   `touches` shows only what its events name.
 * - Linking an ENSv2 name to another record set (`Resolver.link`) changes which records it has without an event for
 *   each, so they are not in `changes`.
 * - A route that sends through a relayer, not as the signer, may need more than the signer's own calls: such a plan
 *   can fail to simulate.
 *
 * **Example** (Showing a write's changes before sending it)
 *
 * ```ts
 * import { Ensforge, Plan, Records, Write } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet, account: "0xA11ce…" })
 * const plan = await Write.prepare(ens, Records.set({ name: "alice.eth", texts: { url: "https://alice.xyz" } }))
 * const { changes } = await Plan.preview(ens, { plan })
 * for (const change of changes) console.log(change.field, change.before, change.after)
 * ```
 *
 * @see Write.simulate
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const preview = (ens: Ensforge.Ensforge, options: preview.Options): Promise<Preview> =>
  run(previewing.preview(ens, options), options)

/**
 * Types of `Plan.preview`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace preview {
  /**
   * What `Plan.preview` simulates: the plan, and the account it runs as.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Parameters {
    readonly plan: Plan
    /** The account the calls run as: the client's signer, else the plan's account, when unset. */
    readonly account?: Address | undefined
  }

  /**
   * Options for `Plan.preview`.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options extends Parameters {
    /** Aborts the preview: it rejects with `signal.reason` and stops its RPC requests. */
    readonly signal?: AbortSignal | undefined
  }

  /**
   * What `Plan.preview` fails with.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type ErrorType = EnsforgeError.EnsforgeError
}
