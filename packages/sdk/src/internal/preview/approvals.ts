import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import {
  type Address,
  getAddress,
  type Hex,
  isAddress,
  isAddressEqual,
  isHex,
  type Log,
  namehash,
  parseEventLogs
} from "viem"

import type * as Approval from "../../Approval.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Event from "../../Event.ts"
import type * as Name from "../../Name.ts"
import type * as Plan from "../../Plan.ts"
import { nonZero } from "../address.ts"
import type { ContractKind } from "../errors/revertMap.ts"
import { readContract, readContractOrUndefined } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"

/**
 * An operator approval a plan's `ApprovalForAll` events set: `owner`'s operator `operator` on `contract`.
 *
 * @internal
 */
export interface OperatorKey {
  readonly contract: Address
  readonly owner: Address
  readonly operator: Address
}

/**
 * A token a plan's `Approval` events approve an address for.
 *
 * @internal
 */
export interface TokenKey {
  readonly contract: Address
  readonly tokenId: bigint
}

const concurrency = { concurrency: "unbounded" } as const

/**
 * The operator approvals the events set, each once.
 *
 * @internal
 */
export const operatorsOf = (events: ReadonlyArray<Event.Event>): ReadonlyArray<OperatorKey> =>
  Arr.dedupeWith(
    Arr.filterMap(events, ({ args, contract, event }) => {
      const { operator, owner } = args

      return event === "ApprovalForAll" && Predicate.isString(owner) && isAddress(owner) &&
          Predicate.isString(operator) && isAddress(operator)
        ? Result.succeed({ contract: getAddress(contract), owner, operator })
        : Result.failVoid
    }),
    (self, that) =>
      isAddressEqual(self.contract, that.contract) && isAddressEqual(self.owner, that.owner) &&
      isAddressEqual(self.operator, that.operator)
  )

/**
 * The tokens the logs' ERC-721 style `Approval` events name, as the BaseRegistrar and the NameWrapper emit them.
 * `Event` does not report them, so they are read from the logs here.
 *
 * @internal
 */
export const approvedTokensOf = (logs: ReadonlyArray<Log>): ReadonlyArray<TokenKey> =>
  // `strict` drops ERC-20 approvals, whose amount shares the topic but is not indexed.
  parseEventLogs({ abi: Abis.shared.erc721, eventName: "Approval", logs: [...logs], strict: true }).map((log) => ({
    contract: log.address,
    tokenId: log.args.tokenId
  }))

const readerOf = (ens: Ensforge.Ensforge, chainId: number, context: EnsforgeError.Context) =>
  Effect.fromResult(Result.flatMap(Reader.make(ens, {}, context), (reader) => Reader.on(reader, chainId)))

// The names ENSv1 gives its approval contracts, as `Approval.setOperator` takes them.
const contractOf = (ens: Ensforge.Ensforge, contract: Address): Approval.Contract => {
  const v1 = ens.deployment.v1?.contracts
  if (v1 === undefined) return contract
  if (isAddressEqual(contract, v1.registry)) return "registry"
  if (isAddressEqual(contract, v1.baseRegistrar)) return "registrar"
  if (isAddressEqual(contract, v1.nameWrapper)) return "wrapper"

  return contract
}

/**
 * The operator approvals the plan changes, read before and after it. An event that sets an approval it already had
 * drops out.
 *
 * @internal
 */
export const operatorChanges = Effect.fnUntraced(function*(
  before: Ensforge.Ensforge,
  after: Ensforge.Ensforge,
  chainId: number,
  operators: ReadonlyArray<OperatorKey>,
  context: EnsforgeError.Context
): Effect.fn.Return<ReadonlyArray<Plan.Change>, EnsforgeError.EnsforgeError> {
  if (operators.length === 0) return []

  const readers = yield* Effect.all([readerOf(before, chainId, context), readerOf(after, chainId, context)])
  // `isApprovedForAll(owner, operator)` has one selector on every ENS registry, the NameWrapper and ERC-721.
  const approved = (reader: Reader.Reader, { contract, operator, owner }: OperatorKey) =>
    readContract(reader, {
      address: contract,
      abi: Abis.shared.erc1155,
      functionName: "isApprovedForAll",
      args: [owner, operator]
    })

  return yield* Effect.map(
    Effect.forEach(operators, (key) =>
      Effect.map(
        Effect.all([approved(readers[0], key), approved(readers[1], key)], concurrency),
        ([was, is]): ReadonlyArray<Plan.Change> =>
          was === is ? [] : [{
            field: "operator",
            contract: contractOf(before, key.contract),
            owner: key.owner,
            operator: key.operator,
            before: was,
            after: is
          }]
      ), concurrency),
    Arr.flatten
  )
})

interface Token extends TokenKey {
  readonly contractKind: ContractKind
}

// A wrapped name's NameWrapper token, or an unwrapped `.eth` second-level name's BaseRegistrar token: the ENSv1
// tokens that take a single-token approval.
const tokenOf = (ens: Ensforge.Ensforge, state: Name.State): Token | null => {
  const v1 = ens.deployment.v1?.contracts
  if (v1 === undefined || state.protocol !== "v1" || state.tokenId === null) return null

  return state.wrapped
    ? { contract: v1.nameWrapper, tokenId: state.tokenId, contractKind: "wrapper" }
    : { contract: v1.baseRegistrar, tokenId: state.tokenId, contractKind: "registrar" }
}

/**
 * The change of an ENSv1 name's token approval, as `Approval.getToken` reads it. It is read only when the plan may
 * change it: an `Approval` event for the name's token, a new token holder, or a new token, such as wrapping makes.
 *
 * @internal
 */
export const tokenApprovalChange = Effect.fnUntraced(function*(
  ens: { readonly before: Ensforge.Ensforge; readonly after: Ensforge.Ensforge },
  chainId: number,
  name: string,
  states: { readonly before: Name.State; readonly after: Name.State },
  approvedTokens: ReadonlyArray<TokenKey>,
  context: EnsforgeError.Context
): Effect.fn.Return<ReadonlyArray<Plan.Change>, EnsforgeError.EnsforgeError> {
  const tokens = [tokenOf(ens.before, states.before), tokenOf(ens.after, states.after)] as const
  const approvedEvent = tokens.some((token) =>
    token !== null &&
    approvedTokens.some((key) => key.tokenId === token.tokenId && isAddressEqual(key.contract, token.contract))
  )
  const moved = states.before.owner !== states.after.owner || tokens[0]?.contract !== tokens[1]?.contract
  if (tokens.every(Predicate.isNull) || !(approvedEvent || moved)) return []

  // A burned or expired token reverts on `getApproved`: it has no approval then.
  const approvedOf = (reader: Reader.Reader, token: Token | null) =>
    token === null
      ? Effect.succeed(null)
      : Effect.map(
        readContractOrUndefined(reader, {
          address: token.contract,
          abi: Abis.shared.erc721,
          functionName: "getApproved",
          args: [token.tokenId],
          contractKind: token.contractKind
        }),
        nonZero
      )
  const [was, is] = yield* Effect.all([
    Effect.flatMap(readerOf(ens.before, chainId, context), (reader) => approvedOf(reader, tokens[0])),
    Effect.flatMap(readerOf(ens.after, chainId, context), (reader) => approvedOf(reader, tokens[1]))
  ], concurrency)

  return was === is ? [] : [{ field: "tokenApproval", name, before: was, after: is }]
})

/**
 * A delegate approval a plan's `Approved` events set: `owner`'s delegate `delegate` for `node` on resolver `contract`.
 *
 * @internal
 */
export interface DelegateKey {
  readonly contract: Address
  readonly owner: Address
  readonly node: Hex
  readonly delegate: Address
}

/**
 * The delegate approvals the events set, each once.
 *
 * @internal
 */
export const delegatesOf = (events: ReadonlyArray<Event.Event>): ReadonlyArray<DelegateKey> =>
  Arr.dedupeWith(
    Arr.filterMap(events, ({ args, contract, event }) => {
      const { delegate, node, owner } = args

      return event === "Approved" && Predicate.isString(owner) && isAddress(owner) && Predicate.isString(delegate) &&
          isAddress(delegate) && Predicate.isString(node) && isHex(node)
        ? Result.succeed({ contract: getAddress(contract), owner, node, delegate })
        : Result.failVoid
    }),
    (self, that) =>
      isAddressEqual(self.contract, that.contract) && isAddressEqual(self.owner, that.owner) &&
      self.node === that.node && isAddressEqual(self.delegate, that.delegate)
  )

/**
 * The delegate approvals the plan changes on `name`, read before and after it. An event that sets an approval it
 * already had drops out.
 *
 * @internal
 */
export const delegateChanges = Effect.fnUntraced(function*(
  ens: { readonly before: Ensforge.Ensforge; readonly after: Ensforge.Ensforge },
  chainId: number,
  name: string,
  delegates: ReadonlyArray<DelegateKey>,
  context: EnsforgeError.Context
): Effect.fn.Return<ReadonlyArray<Plan.Change>, EnsforgeError.EnsforgeError> {
  const node = namehash(name)
  const own = delegates.filter((key) => key.node === node)
  if (own.length === 0) return []

  const readers = yield* Effect.all([readerOf(ens.before, chainId, context), readerOf(ens.after, chainId, context)])
  // A resolver deployed by the plan has no code before it: no delegate then.
  const approved = (reader: Reader.Reader, { contract, delegate, owner }: DelegateKey) =>
    Effect.map(
      readContractOrUndefined(reader, {
        address: contract,
        abi: Abis.v1.publicResolver,
        functionName: "isApprovedFor",
        args: [owner, node, delegate],
        contractKind: "resolver"
      }),
      (value) => value === true
    )

  return yield* Effect.map(
    Effect.forEach(own, (key) =>
      Effect.map(
        Effect.all([approved(readers[0], key), approved(readers[1], key)], concurrency),
        ([was, is]): ReadonlyArray<Plan.Change> =>
          was === is ? [] : [{
            field: "delegate",
            name,
            resolver: key.contract,
            owner: key.owner,
            delegate: key.delegate,
            before: was,
            after: is
          }]
      ), concurrency),
    Arr.flatten
  )
})
