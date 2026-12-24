import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Str from "effect/String"
import { type Address, getAddress, isAddress, isAddressEqual } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as PrimaryName from "../../PrimaryName.ts"
import * as ResolverError from "../../ResolverError.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import * as Coin from "../coinType/coinType.ts"
import { load } from "../name/load.ts"
import { invalidName, normalize } from "../name/normalize.ts"
import { partsOf } from "../name/parts.ts"
import { make as makePlan } from "../plan/plan.ts"
import { recordCalls, resolverCall } from "../records/write/calls.ts"
import { defaultRecordWarnings, readWriteTarget } from "../records/write/profiles.ts"
import type { Reader } from "../rpc/reader.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { defaultCoinType, ethCoinType, primaryNameCoinType } from "./coin.ts"
import { resolvesBack } from "./forward.ts"
import { claimPlan, l2Plan } from "./l2.ts"
import { reverseCalls } from "./plan.ts"
import { plannedForward } from "./plannedForward.ts"

/**
 * Whether the name resolves back to `target` for a primary name of `coinType` on Ethereum: no warning when it does, a
 * warning when a default name resolves back on Ethereum only, `undefined` when it does not resolve back at all.
 */
const forwardMatch = Effect.fnUntraced(function*(
  reader: Reader,
  name: string,
  target: Address,
  coinType: bigint,
  ensureForward: boolean
): Effect.fn.Return<ReadonlyArray<Plan.Warning> | undefined, EnsforgeError.EnsforgeError> {
  const planned = reader.earlier.length === 0 ? undefined : yield* plannedForward(reader, name, ensureForward)
  const matches = planned ?? ((address: Address, coin: bigint) => resolvesBack(reader, name, address, coin))
  if (yield* matches(target, coinType)) return []
  if (coinType === ethCoinType || !(yield* matches(target, ethCoinType))) return undefined

  return [{
    code: "DEFAULT_PRIMARY_NAME_ETHEREUM_ONLY",
    message: `${name} has only an Ethereum address, so it is the primary name on Ethereum alone; set its default EVM `
      + "address for other chains"
  }]
})

/**
 * The call that writes the name's missing forward address: `target` for `coinType` on the name's own resolver, keyed
 * as that resolver's setters take it, with the warnings of writing there.
 */
const forwardCall = Effect.fnUntraced(function*(
  reader: Reader,
  name: string,
  target: Address,
  coinType: bigint
): Effect.fn.Return<
  { readonly calls: ReadonlyArray<Plan.Call>; readonly warnings: ReadonlyArray<Plan.Warning> },
  EnsforgeError.EnsforgeError
> {
  const parts = partsOf(name)
  const { state } = yield* load(reader, parts)
  if (state.resolver === null) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.ResolverNotFound({ ensName: name, detail: "`ensureForward` writes to its resolver" }),
      ...reader.context,
      ensName: name
    })
  }

  // A PermissionedResolver keys its setters by DNS-encoded name, a PublicResolver by node.
  const writeTarget = yield* readWriteTarget(reader, state.resolver, parts.node)
  const calls = yield* recordCalls(parts, { addresses: { [String(coinType)]: target } }, {
    keying: writeTarget.keying
  }, reader.context)

  return {
    calls: [resolverCall(state.resolver, calls)],
    warnings: yield* defaultRecordWarnings(reader, state.resolver, parts, writeTarget)
  }
})

const namePlan = Effect.fnUntraced(function*(
  context: PlanContext,
  options: PrimaryName.set.NameOptions
): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
  const { reader } = context
  const input = (reason: InputError.Reason) => new InputError.InputError({ reason, ...reader.context })

  const signer = context.account
  if (signer === undefined) {
    return yield* new WalletError.WalletError({ reason: new WalletError.AccountNotFound({}), ...reader.context })
  }
  if (options.address !== undefined && !isAddress(options.address, { strict: false })) {
    return yield* input(new InputError.InvalidAddress({ input: options.address }))
  }
  const target = options.address === undefined ? signer : getAddress(options.address)

  // A primary name is stored as given, and readers show only normalized names without encoded labels (`[af2c…]`).
  const name = options.name ?? ""
  if (Result.getOrUndefined(normalize(name)) !== name || Str.includes("[")(name)) {
    return yield* invalidName(options.name, { detail: "a primary name must be normalized, with plain labels" }, {
      ...reader.context
    })
  }

  const coinType = yield* primaryNameCoinType(
    options.coin === "all" ? "default" : options.coin,
    reader.ens.chain.id,
    reader.context
  )
  const verify = options.verify !== false
  const ensureForward = options.ensureForward === true && name !== ""
  const sender = (yield* context.sender) ?? signer

  // Other EVM chains keep their primary names in their own reverse registrar (ENSIP-19).
  if (coinType !== ethCoinType && coinType !== defaultCoinType) {
    if (ensureForward) {
      return yield* input(
        new InputError.InvalidCoinType({
          input: options.coin,
          detail: "`ensureForward` writes Ethereum and default addresses only; set the name's address for the chain "
            + "with `Records.set` first"
        })
      )
    }
    // The L2 registrar names `msg.sender`; there is no entry point a route sending as another account could use.
    if (!isAddressEqual(sender, signer)) {
      return yield* new ConfigError.ConfigError({
        reason: new ConfigError.UnsupportedOnDeployment({
          feature: "L2 primary names through a route that sends as another account",
          detail: "send without `via`, or relay a claim from `PrimaryName.signClaim`"
        }),
        ...reader.context
      })
    }

    return yield* l2Plan(reader, {
      signer,
      target,
      chainId: Coin.toChainId(coinType) ?? reader.ens.chain.id,
      name,
      verify
    })
  }

  if (ensureForward && !isAddressEqual(target, signer)) {
    return yield* input(
      new InputError.InvalidAddress({ input: options.address, detail: "`ensureForward` sets the signer's own name" })
    )
  }

  const matched = name === "" || !(verify || ensureForward)
    ? []
    : yield* forwardMatch(reader, name, target, coinType, ensureForward)
  if (matched === undefined && !ensureForward) {
    return yield* new ResolverError.ResolverError({
      reason: new ResolverError.PrimaryNameMismatch({
        detail: `${name} does not resolve to ${target}; set its address first, pass \`ensureForward: true\`, or pass `
          + "`verify: false`"
      }),
      ...reader.context,
      ensName: name
    })
  }
  const forward = matched === undefined
    ? yield* forwardCall(reader, name, target, coinType)
    : { calls: [], warnings: matched }

  const reverse = yield* reverseCalls(reader, {
    target,
    signer,
    sender,
    scope: options.coin === "all" ? "all" : coinType === ethCoinType ? "eth" : "default",
    name
  })
  const description = name === "" ? "Clear primary name" : "Set primary name"

  return makePlan({
    operation: "PrimaryName.set",
    chainId: reader.ens.chain.id,
    account: signer,
    steps: [
      ...(forward.calls.length === 0
        ? []
        : [{ id: "forward", description: `Set the address of ${name}`, calls: forward.calls }]),
      ...(reverse.calls.length === 0 ? [] : [{ id: "write", description, calls: reverse.calls }]),
      ...(reverse.signerCalls.length === 0 ? [] : [{
        id: reverse.calls.length === 0 ? "write" : "signer",
        description,
        calls: reverse.signerCalls,
        from: "signer" as const
      }])
    ],
    warnings: [...forward.warnings, ...reverse.warnings],
    touches: { names: forward.calls.length === 0 ? [] : [name], addresses: [target] }
  })
})

/** @internal */
export const set = (options: PrimaryName.set.Options): Write.Write<void, PrimaryName.set.ErrorType> =>
  makeWrite({
    options,
    operation: "PrimaryName.set",
    plan: (context) =>
      (options.claim === undefined
        ? namePlan(context, options)
        : claimPlan(context.reader, context.account, options)) as Effect.Effect<Plan.Plan, PrimaryName.set.ErrorType>,
    value: () => undefined,
    contractKind: "registrar",
    // L2 reverse records took routes in 1.0, unlike writes of L2 names.
    routesOnOtherChains: true
  })
