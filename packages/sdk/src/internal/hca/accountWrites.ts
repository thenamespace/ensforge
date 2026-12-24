import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Hca from "../../Hca.ts"
import * as HcaError from "../../HcaError.ts"
import type * as Plan from "../../Plan.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { requireAddress } from "../address.ts"
import { make as makePlan } from "../plan/plan.ts"
import { hasCode } from "../reverse/calls.ts"
import type { Reader } from "../rpc/reader.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { predictAddress, readAccountAt } from "./account.ts"
import { deployCall, executeByOwnerCall } from "./calls.ts"
import { type HcaContracts, requireHca } from "./deployment.ts"
import { upgradeOf } from "./reads.ts"

// What every account write starts with: the HCA contracts and the signer, who owns the HCA.
const setup = Effect.fnUntraced(function*(
  context: PlanContext,
  operation: string
): Effect.fn.Return<
  { readonly reader: Reader; readonly contracts: HcaContracts; readonly owner: Address },
  EnsforgeError.EnsforgeError
> {
  const reader = { ...context.reader, context: { ...context.reader.context, operation } }
  const contracts = yield* Effect.fromResult(requireHca(reader.ens, reader.chainId))
  const owner = context.account
  if (owner === undefined) {
    return yield* new WalletError.WalletError({
      reason: new WalletError.AccountNotFound({ detail: "an HCA belongs to the account that signs" }),
      ...reader.context
    })
  }

  return { reader: { ...reader, context: { ...reader.context, account: owner } }, contracts, owner }
})

// Every account write is one call the owner sends itself: the HCA checks `msg.sender` against its owner, so a route
// must not send it as the HCA.
const planOf = (
  operation: string,
  reader: Reader,
  owner: Address,
  step: { readonly id: string; readonly description: string; readonly call: Plan.Call }
): Plan.Plan =>
  makePlan({
    operation,
    chainId: reader.chainId,
    account: owner,
    steps: [{ id: step.id, description: step.description, calls: [step.call], from: "signer" }],
    touches: { names: [], addresses: [step.call.to] }
  })

/** @internal */
export const deploy = (): Write.Write<{ readonly address: Address }, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options: undefined,
    operation: "Hca.deploy",
    contractKind: "hca",
    plan: Effect.fnUntraced(function*(context) {
      const { contracts, owner, reader } = yield* setup(context, "Hca.deploy")

      return {
        ...planOf("Hca.deploy", reader, owner, {
          id: "deploy",
          description: "Deploy your HCA",
          call: deployCall(contracts, owner)
        }),
        deploys: [{ contract: "hca", address: predictAddress(contracts, owner) }]
      }
    }),
    value: (plan) => ({ address: plan.deploys[0]!.address })
  })

/** @internal */
export const upgrade = (options: Hca.upgrade.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "Hca.upgrade",
    contractKind: "hca",
    plan: Effect.fnUntraced(function*(context) {
      const { contracts, owner, reader } = yield* setup(context, "Hca.upgrade")
      const implementation = yield* Effect.fromResult(
        requireAddress(options.implementation, "implementation", reader.context)
      )

      const account = yield* readAccountAt(reader, contracts, { owner })
      const upgrade = yield* upgradeOf(reader, account, implementation)
      if (!upgrade.allowed) {
        return yield* new HcaError.HcaError({
          reason: new HcaError.HcaUpgradeNotAllowed({
            implementation,
            reason: upgrade.reason === "same" ? "same" : "not-approved",
            detail: account.deployed ? undefined : "the HCA is not deployed"
          }),
          ...reader.context
        })
      }

      return planOf("Hca.upgrade", reader, owner, {
        id: "upgrade",
        description: "Upgrade your HCA",
        call: {
          to: account.address,
          data: encodeFunctionData({
            abi: Abis.v2.standaloneSingleOwnerHca,
            functionName: "upgradeToAndCall",
            args: [implementation, "0x"]
          }),
          value: BigInt(0)
        }
      })
    }),
    value: () => undefined
  })

/** @internal */
export const addDeposit = (options: Hca.addDeposit.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "Hca.addDeposit",
    plan: Effect.fnUntraced(function*(context) {
      const { contracts, owner, reader } = yield* setup(context, "Hca.addDeposit")
      // The EntryPoint keeps deposits for any address, so the HCA need not be deployed.
      const address = options.address === undefined
        ? predictAddress(contracts, owner)
        : yield* Effect.fromResult(requireAddress(options.address, "address", reader.context))

      return planOf("Hca.addDeposit", reader, owner, {
        id: "deposit",
        description: "Add to your HCA's EntryPoint deposit",
        call: {
          to: contracts.entryPoint,
          data: encodeFunctionData({ abi: Abis.shared.entryPoint, functionName: "depositTo", args: [address] }),
          value: options.amount
        }
      })
    }),
    value: () => undefined
  })

/** @internal */
export const withdrawDeposit = (
  options: Hca.withdrawDeposit.Options
): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "Hca.withdrawDeposit",
    contractKind: "hca",
    plan: Effect.fnUntraced(function*(context) {
      const { contracts, owner, reader } = yield* setup(context, "Hca.withdrawDeposit")
      const to = yield* Effect.fromResult(requireAddress(options.to, "to", reader.context))
      const address = predictAddress(contracts, owner)
      // The EntryPoint keeps a deposit made before the HCA existed; the HCA is deployed first to withdraw it.
      const deployed = yield* hasCode(reader, address)

      // Only the account itself may withdraw (Nexus `onlyEntryPointOrSelf`), so the owner runs it through the HCA.
      const withdraw = executeByOwnerCall(address, [{
        to: address,
        data: encodeFunctionData({
          abi: Abis.v2.standaloneSingleOwnerHca,
          functionName: "withdrawDepositTo",
          args: [to, options.amount]
        }),
        value: BigInt(0)
      }], BigInt(0))

      return makePlan({
        operation: "Hca.withdrawDeposit",
        chainId: reader.chainId,
        account: owner,
        steps: [{
          id: "withdraw",
          description: "Withdraw from your HCA's EntryPoint deposit",
          calls: deployed ? [withdraw] : [deployCall(contracts, owner), withdraw],
          from: "signer"
        }],
        deploys: deployed ? [] : [{ contract: "hca", address }],
        touches: { names: [], addresses: [address] }
      })
    }),
    value: () => undefined
  })
