import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { encodeFunctionData } from "viem"

import type * as EnsforgeError from "../../../EnsforgeError.ts"
import type * as Plan from "../../../Plan.ts"
import * as WalletError from "../../../WalletError.ts"
import type * as Write from "../../../Write.ts"
import { make as makePlan } from "../../plan/plan.ts"
import { make as makeWrite } from "../../write/write.ts"
import { readAccount } from "../account.ts"
import { deployCall } from "../calls.ts"
import { requireHca } from "../deployment.ts"

const operation = "HcaSession.revokeAll"

/**
 * Revokes every session of the signer's HCA: `revokeSessions()` bumps its session nonce, which every session approval
 * hashes. An undeployed HCA is deployed first, so sessions signed for its predicted address die too (M35).
 *
 * **Details**
 *
 * `revokeSessions()` is `onlyOwner` and refuses the account's own execution paths, so the owner sends it directly,
 * also when a route sends the write (`from: "signer"`).
 *
 * @internal
 */
export const revokeAll = (): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options: undefined,
    operation,
    plan: Effect.fnUntraced(function*(context) {
      const { chainId } = context.reader
      const contracts = yield* Effect.fromResult(requireHca(context.ens, chainId))
      const owner = context.account
      if (owner === undefined) {
        return yield* new WalletError.WalletError({
          reason: new WalletError.AccountNotFound({ detail: "the HCA is the signer's" }),
          operation,
          chainId
        })
      }

      const account = yield* readAccount(context.ens, chainId, { owner })
      const from = context.routed ? { from: "signer" as const } : {}
      const steps: Array<Plan.Step> = account.deployed
        ? []
        : [{ id: "hca-deploy", description: "Deploy HCA", calls: [deployCall(contracts, owner)], ...from }]
      steps.push({
        id: "revoke",
        description: "Revoke HCA sessions",
        calls: [{
          to: account.address,
          data: encodeFunctionData({ abi: Abis.v2.standaloneSingleOwnerHca, functionName: "revokeSessions" }),
          value: BigInt(0)
        }],
        ...from
      })

      return makePlan({
        operation,
        chainId,
        account: owner,
        steps,
        deploys: account.deployed ? [] : [{ contract: "hca", address: account.address }]
      })
    }),
    value: () => undefined
  })
