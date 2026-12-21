import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import type { Address, Hex } from "viem"

import type * as AuthorizationError from "../../AuthorizationError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import * as WalletError from "../../WalletError.ts"
import { sameAddress } from "../address.ts"
import { load as loadName, type Loaded } from "../name/load.ts"
import { invalidName } from "../name/normalize.ts"
import { type Parts, parts as toParts, partsOf } from "../name/parts.ts"
import { wrappedLabel } from "../name/wrappedLabel.ts"
import { type Check, evaluate, parentReach, wrapperHolds } from "../permission/evaluate.ts"
import { readFacts } from "../permission/facts.ts"
import type { Reader } from "../rpc/reader.ts"
import type { PlanContext } from "../write/write.ts"

/**
 * A subname and its parent, both loaded.
 *
 * @internal
 */
export interface Subject {
  readonly child: Loaded
  readonly parent: Loaded
}

/**
 * The parts of a subname and of its parent.
 *
 * @internal
 */
export interface SubjectParts {
  readonly child: Parts
  readonly parent: Parts
}

/**
 * The parts of a subname and of its parent. A second-level name is registered, not created under its TLD.
 *
 * @internal
 */
export const subnameParts = (
  name: string,
  context: EnsforgeError.Context
): Result.Result<SubjectParts, InputError.InputError> =>
  Result.flatMap(toParts(name, context), (child) => {
    const parent = child.name.slice(child.name.indexOf(".") + 1)
    if (!child.name.includes(".") || !parent.includes(".")) {
      return Result.fail(
        invalidName(
          name,
          { detail: "a subname needs a parent below a top-level name; register the name instead" },
          context
        )
      )
    }

    return Result.succeed({ child, parent: partsOf(parent) })
  })

/**
 * The parts of a subname and its parent, and a reader whose errors carry the write's operation and the subname.
 *
 * @internal
 */
export const subnameReader = (
  base: Reader,
  name: string,
  operation: string
): Result.Result<{ readonly parts: SubjectParts; readonly reader: Reader }, InputError.InputError> =>
  Result.map(subnameParts(name, { ...base.context, operation }), (parts) => ({
    parts,
    reader: { ...base, context: { ...base.context, operation, ensName: parts.child.name } }
  }))

/**
 * The account a subname write's calls run as, which its routes give tokens to: the route's sender, else the signer.
 *
 * @internal
 */
export const senderOf = Effect.fnUntraced(function*(
  context: PlanContext,
  reader: Reader
): Effect.fn.Return<Address, EnsforgeError.EnsforgeError> {
  const sender = (yield* context.sender) ?? context.account
  if (sender !== undefined) return sender

  return yield* new WalletError.WalletError({
    reason: new WalletError.AccountNotFound({
      detail: "a subname write picks its calls for the account that sends it"
    }),
    ...reader.context
  })
})

/**
 * Loads a subname and its parent in one round of reads.
 *
 * @internal
 */
export const load = (
  reader: Reader,
  parts: SubjectParts
): Effect.Effect<Subject, EnsforgeError.EnsforgeError> =>
  Effect.all({ child: loadName(reader, parts.child), parent: loadName(reader, parts.parent) }, {
    concurrency: "unbounded"
  })

/**
 * How the NameWrapper and the ENSv1 registry hold a subname (`research/fixes-1.2/subnames-v1.md` §1):
 *
 * - `U`: unwrapped, the registry owner is not the NameWrapper;
 * - `W`: the NameWrapper holds it;
 * - `W0`: the registry owner is the NameWrapper but the token has no holder: an emancipated child that expired.
 *
 * @internal
 */
export type Held = "U" | "W" | "W0"

/**
 * Everything the ENSv1 route tables decide on, for one signer, so they stay pure.
 *
 * @internal
 */
export interface V1Facts {
  readonly context: EnsforgeError.Context
  readonly signer: Address
  readonly registry: Address
  readonly nameWrapper: Address
  readonly node: Hex
  readonly parentNode: Hex
  readonly labelhash: Hex
  /** The label in text for the NameWrapper's label-keyed calls; `undefined` when it is known only by its hash. */
  readonly label: string | undefined
  /** Whether the NameWrapper holds the parent. `false` for an ENSv2 parent, which has no ENSv1 parent route. */
  readonly parentWrapped: boolean
  readonly held: Held
  readonly current: {
    readonly registryOwner: Address
    readonly resolver: Address
    readonly ttl: bigint
    readonly wrapperOwner: Address
    readonly expiry: bigint
    readonly fuses: number
  }
  /** The signer's authority to rewrite the parent's children (`manageSubnames` on the parent). */
  readonly parent: Check
  /** Whether a wrapped parent reaches the child; none under an unwrapped parent, where nothing blocks it. */
  readonly reach: Option.Option<AuthorizationError.FuseBurned>
  /** The signer's checks as the child's holder. */
  readonly holder: {
    readonly clearRecord: Check
    readonly setResolver: Check
    readonly transfer: Check
    readonly renew: Check
  }
}

/**
 * Reads the facts the ENSv1 route tables need for an ENSv1 subname: the signer's authority on both names, in one
 * round, and the label in text when the NameWrapper needs it (M15).
 *
 * @internal
 */
export const v1Facts = Effect.fnUntraced(function*(
  reader: Reader,
  { child, parent }: Subject,
  signer: Address,
  context: EnsforgeError.Context
): Effect.fn.Return<V1Facts | undefined, EnsforgeError.EnsforgeError> {
  const contracts = reader.ens.deployment.v1?.contracts
  const v1 = child.data.v1
  if (contracts === undefined || v1 === undefined) return undefined

  const nameWrapper = contracts.nameWrapper
  const parentWrapped = parent.state.protocol === "v1" && parent.state.wrapped
  const held: Held = wrapperHolds(v1, nameWrapper) ? "W" : sameAddress(v1.registryOwner, nameWrapper) ? "W0" : "U"
  const holderOperations = ["clearRecord", "setResolver", "transfer", "renew"] as const

  const { parentFacts, childFacts, label } = yield* Effect.all({
    parentFacts: parent.state.protocol === "v1"
      ? Effect.map(readFacts(reader, parent, signer, ["manageSubnames"]), Option.some)
      : Effect.succeedNone,
    childFacts: readFacts(reader, child, signer, holderOperations),
    label: wrappedLabel(reader, child.data.parts)
  }, { concurrency: "unbounded" })
  const [clearRecord, setResolver, transfer, renew] = holderOperations.map((operation) =>
    evaluate(childFacts, operation)
  ) as [Check, Check, Check, Check]

  return {
    context,
    signer,
    registry: contracts.registry,
    nameWrapper,
    node: child.data.parts.node,
    parentNode: parent.data.parts.node,
    labelhash: child.data.parts.labelhash,
    label,
    parentWrapped,
    held,
    current: {
      registryOwner: v1.registryOwner,
      resolver: v1.resolver,
      ttl: v1.ttl,
      wrapperOwner: v1.wrapper.owner,
      expiry: v1.wrapper.expiry,
      fuses: v1.wrapper.fuses
    },
    parent: Option.match(parentFacts, {
      onNone: () => ({ _tag: "Unsupported", detail: "the parent is on ENSv2" }),
      onSome: (facts) => evaluate(facts, "manageSubnames")
    }),
    reach: parentWrapped ? parentReach(v1, parent.data.v1?.wrapper.fuses ?? 0, child.data.now) : Option.none(),
    holder: { clearRecord, setResolver, transfer, renew }
  }
})
