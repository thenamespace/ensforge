import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { hexToBigInt, isAddressEqual, labelhash, parseEventLogs, type TransactionReceipt } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registration from "../../Registration.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { requireV2 } from "./contracts.ts"
import { renewalsOf } from "./planned.ts"

const logsOf = (receipts: ReadonlyArray<TransactionReceipt>) => Arr.flatMap(receipts, (receipt) => receipt.logs)

/**
 * The names of `plan` a confirmed registration registered (ETHRegistrar `NameRegistered`) and what they cost: the
 * receipts also hold the registrations of the writes sent with it. The event has
 * the duration, not the expiry, and the token id the registry gives may change later (contracts-v2 v2.0.2), so both
 * are read from the ETHRegistry after the receipt.
 *
 * @internal
 */
export const registeredNames = Effect.fnUntraced(function*(
  reader: Reader,
  plan: Plan.Plan,
  receipts: ReadonlyArray<TransactionReceipt>
): Effect.fn.Return<Pick<Registration.register.Output, "names" | "paid">, EnsforgeError.EnsforgeError> {
  const v2 = yield* requireV2(reader)
  const logs = Arr.filter(
    parseEventLogs({ abi: Abis.v2.ethRegistrar, eventName: "NameRegistered", logs: logsOf(receipts) }),
    (log) =>
      isAddressEqual(log.address, v2.contracts.ethRegistrar)
      && plan.touches?.names.includes(`${log.args.label}.eth`) === true
  )

  const names = yield* Effect.forEach(logs, (log) =>
    Effect.map(
      readContract(reader, {
        address: v2.contracts.ethRegistry,
        abi: Abis.v2.permissionedRegistry,
        functionName: "getState",
        args: [log.args.tokenId]
      }),
      (state) => ({ name: `${log.args.label}.eth`, tokenId: state.tokenId, expiry: state.expiry })
    ), { concurrency: "unbounded" })

  return { names, paid: Arr.reduce(logs, BigInt(0), (sum, log) => sum + log.args.base + log.args.premium) }
})

/**
 * The names of `plan` a confirmed renewal renewed (`NameRenewed`, from the ETHRegistrar or ETHRenewerV1) and what they
 * cost: the receipts also hold the renewals of the writes sent with it.
 * For an ENSv1 name the event's `newExpiry` is its ENSv2 reservation's, which differs by the grace periods, so its
 * expiry is read from the BaseRegistrar, as `Name.get` reads it.
 *
 * @internal
 */
export const renewedNames = Effect.fnUntraced(function*(
  reader: Reader,
  plan: Plan.Plan,
  receipts: ReadonlyArray<TransactionReceipt>
): Effect.fn.Return<Registration.renew.Output, EnsforgeError.EnsforgeError> {
  const v2 = yield* requireV2(reader)
  const renewer = v2.migration.ethRenewerV1
  const baseRegistrar = reader.ens.deployment.v1?.contracts.baseRegistrar
  const all = parseEventLogs({ abi: Abis.v2.ethRegistrar, eventName: "NameRenewed", logs: logsOf(receipts) })
  // One event each, though a write sent with this one may renew the same name for as long.
  const logs = Arr.getSomes(
    Arr.map(
      renewalsOf(plan),
      (renewal) =>
        Arr.findFirst(
          all,
          ({ address, args }) =>
            isAddressEqual(address, renewal.renewer) && args.label === renewal.label
            && args.duration === renewal.duration
        )
    )
  )

  const names = yield* Effect.forEach(logs, (log) => {
    const name = `${log.args.label}.eth`

    return !isAddressEqual(log.address, renewer) || baseRegistrar === undefined
      ? Effect.succeed({ name, expiry: log.args.newExpiry })
      : Effect.map(
        readContract(reader, {
          address: baseRegistrar,
          abi: Abis.v1.baseRegistrar,
          functionName: "nameExpires",
          args: [hexToBigInt(labelhash(log.args.label))]
        }),
        (expiry) => ({ name, expiry })
      )
  }, { concurrency: "unbounded" })

  return { names, paid: Arr.reduce(logs, BigInt(0), (sum, log) => sum + log.args.amount) }
})
