import * as Abis from "@ensforge/contracts/Abis"
import * as HcaSessionTypes from "@ensforge/contracts/HcaSession"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import * as Effect from "effect/Effect"
import { encodeFunctionData, maxUint48, maxUint96, zeroHash } from "viem"
import { signTypedData } from "viem/actions"

import type * as Ensforge from "../../../Ensforge.ts"
import type * as EnsforgeError from "../../../EnsforgeError.ts"
import * as HcaError from "../../../HcaError.ts"
import type * as HcaSession from "../../../HcaSession.ts"
import * as InputError from "../../../InputError.ts"
import { requireAddress } from "../../address.ts"
import { fromViem } from "../../errors/fromViem.ts"
import { deployPermissionedResolver } from "../../resolver/deploy.ts"
import { context as viaContext } from "../../write/route.ts"
import { resolveSigner } from "../../write/signer.ts"
import { readAccount } from "../account.ts"
import { requireHca } from "../deployment.ts"
import { membersOf } from "../executors/make.ts"
import { approval } from "./domain.ts"

const operation = "HcaSession.authorize"

// The ENS app's refund ceilings: $20k per ETH and 100 USDC per intent. The gas overhead ceiling also bounds what a
// relayer may charge per intent, so it is four times a quoted overhead, between 500k and 100M gas.
const defaultMaxExchangeRate = BigInt(20_000_000_000)
const defaultMaxAmount = BigInt(100_000_000)
const minGasOverhead = BigInt(500_000)
const maxGasOverhead = BigInt(100_000_000)

/**
 * The owner signs a session approval for the HCA of the signer (or `account`), and gets the session's fields. The
 * public modules make the `Session`: this module imports only its type, so `HcaSession` can import this one.
 *
 * @internal
 */
export const authorize = Effect.fnUntraced(function*(
  ens: Ensforge.Ensforge,
  options: HcaSession.authorize.Options
): Effect.fn.Return<ConstructorParameters<typeof HcaSession.Session>[0], EnsforgeError.EnsforgeError> {
  const chainId = ens.chain.id
  const contracts = yield* Effect.fromResult(requireHca(ens, chainId))
  const v2 = ens.deployment.v2
  if (v2 === undefined) {
    return yield* new HcaError.HcaError({ reason: new HcaError.HcaUnavailable({ chainId }), operation, chainId })
  }

  const context = { operation, chainId }
  if (!Number.isSafeInteger(options.validUntil)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "validUntil",
        input: options.validUntil,
        detail: "pass whole Unix seconds"
      }),
      ...context
    })
  }
  const sessionKey = yield* Effect.fromResult(requireAddress(options.sessionKey, "sessionKey", context))
  const signer = yield* resolveSigner(ens, chainId, options.account)
  const owner = signer.address
  const account = yield* readAccount(ens, chainId, { owner })
  const hca = account.address

  // The resolver the ENS app gives every HCA: its shared PermissionedResolver, which a session may deploy.
  const resolver = options.resolver === undefined
    ? deployPermissionedResolver(v2, {
      deployer: hca,
      writers: [hca, owner],
      grants: [],
      salt: VerifiableProxy.ownedResolverSalt(hca),
      records: []
    }).address
    : yield* Effect.fromResult(requireAddress(options.resolver, "resolver", context))

  // M34: the overhead ceiling is sized from a commit-shaped quote when the executor can give one, as the ENS app does.
  const quoteRefund = options.executor === undefined || options.refund?.maxGasOverhead !== undefined
    ? undefined
    : membersOf(options.executor).quoteRefund
  const quoted = quoteRefund === undefined ? undefined : yield* quoteRefund(
    {
      chainId,
      hca,
      owner,
      deployed: account.deployed,
      calls: [{
        to: v2.contracts.ethRegistrar,
        data: encodeFunctionData({ abi: Abis.v2.ethRegistrar, functionName: "commit", args: [zeroHash] }),
        value: BigInt(0)
      }],
      description: "Quote a session's refund"
    },
    yield* viaContext(ens, chainId, signer.account),
    ens
  )

  const refundToken = options.refund?.token ?? quoted?.token ?? v2.paymentTokens?.usdc
  if (refundToken === undefined) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "refund.token",
        detail: "this deployment has no default refund token"
      }),
      ...context
    })
  }

  const sized = (quoted?.gasOverhead ?? BigInt(0)) * BigInt(4)
  const terms = {
    validUntil: options.validUntil,
    sessionNonce: account.sessionNonce,
    resolver,
    refundToken: yield* Effect.fromResult(requireAddress(refundToken, "refund.token", context)),
    maxRefundExchangeRate: options.refund?.maxExchangeRate ?? defaultMaxExchangeRate,
    maxRefundGasOverhead: options.refund?.maxGasOverhead ??
      (sized < minGasOverhead ? minGasOverhead : sized > maxGasOverhead ? maxGasOverhead : sized),
    maxRefundAmount: options.refund?.maxAmount ?? defaultMaxAmount
  }

  // The validator packs these as uint48 and uint96: a larger value would be signed truncated.
  const limits = [
    ["validUntil", BigInt(terms.validUntil), maxUint48],
    ["refund.maxExchangeRate", terms.maxRefundExchangeRate, maxUint96],
    ["refund.maxGasOverhead", terms.maxRefundGasOverhead, maxUint48],
    ["refund.maxAmount", terms.maxRefundAmount, maxUint96]
  ] as const
  for (const [argument, value, max] of limits) {
    if (value < BigInt(0) || value > max) {
      return yield* new InputError.InputError({
        reason: new InputError.InvalidArgument({
          argument,
          input: argument === "validUntil" ? terms.validUntil : value,
          detail: `the HCA validator stores it in ${max === maxUint48 ? "48" : "96"} bits`
        }),
        ...context
      })
    }
  }

  const salt = HcaSessionTypes.salt({ ...terms, validUntil: BigInt(terms.validUntil) })
  const signed = HcaSessionTypes.signedSession({ account: hca, sessionKey, salt })
  const sessionDigest = HcaSessionTypes.digest(signed)
  const { typedData, signingDomain } = approval(contracts, [{ chainId, session: signed }])
  const ownerSignature = yield* Effect.tryPromise({
    try: () => signTypedData(signer.wallet, { account: signer.account, ...typedData }),
    catch: (error) => fromViem(error, { ...context, account: owner })
  })

  return {
    chainId,
    hca,
    owner,
    sessionKey,
    terms,
    permissionId: HcaSessionTypes.permissionId({ sessionKey, salt }),
    sessionDigest,
    chains: [{ chainId, sessionDigest }],
    ownerSignature,
    signingDomain
  }
})
