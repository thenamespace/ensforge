import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { type Address, isAddressEqual, isHex } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Hca from "../../Hca.ts"
import * as HcaError from "../../HcaError.ts"
import type * as HcaExecutor from "../../HcaExecutor.ts"
import type * as Plan from "../../Plan.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { readContract } from "../rpc/readContract.ts"
import { make as makeReader } from "../rpc/reader.ts"
import { make as makeVia } from "../write/route.ts"
import { resolveSigner } from "../write/signer.ts"
import { receiptsOf, sendSequential } from "../write/transport.ts"
import { predictAddress, readAccount, readBalance } from "./account.ts"
import { revokeHelperOperator, tokenApprovals } from "./approvals.ts"
import { executions } from "./batching.ts"
import { balanceAfter, deployCall, executeByOwnerCall, innerCalls, valueOf } from "./calls.ts"
import { requireHca } from "./deployment.ts"
import { membersOf } from "./executors/make.ts"
import { owner as ownerExecutor } from "./executors/owner.ts"
import { planFunding } from "./funding.ts"
import { checkSessionCalls } from "./session/checkCalls.ts"
import { checkSession } from "./session/status.ts"

type Need = "sessions" | "sponsorship" | "deploys" | "send"

const ownerOf = (context: Write.Write.Via.Context): Result.Result<Address, WalletError.WalletError> =>
  context.account === undefined
    ? Result.fail(
      new WalletError.WalletError({
        reason: new WalletError.AccountNotFound({
          detail: "an HCA route sends as the signer's HCA: sign as its owner"
        }),
        chainId: context.chainId
      })
    )
    : Result.succeed(context.account)

const fits = (executor: HcaExecutor.HcaExecutor<unknown>, need: Need): boolean =>
  need === "send" ? membersOf(executor).send !== undefined : executor.capabilities[need]

/**
 * The first executor that has every capability the write needs: sessions and sending for a session, and deploying
 * for a session on an undeployed HCA, which no owner transaction may deploy.
 *
 * @internal
 */
export const chooseExecutor = (
  executors: ReadonlyArray<HcaExecutor.HcaExecutor<unknown>>,
  options: { readonly session: boolean; readonly deployed: boolean; readonly chainId: number }
): Result.Result<HcaExecutor.HcaExecutor<unknown>, HcaError.HcaError> => {
  const needs: ReadonlyArray<Need> = options.session
    ? ["sessions", "send", ...(options.deployed ? [] : ["deploys" as const])]
    : []
  const executor = executors.find((candidate) => needs.every((need) => fits(candidate, need)))

  return executor === undefined
    ? Result.fail(
      new HcaError.HcaError({
        reason: new HcaError.HcaExecutorUnsupported({ needs, executors: executors.map((candidate) => candidate.id) }),
        chainId: options.chainId
      })
    )
    : Result.succeed(executor)
}

/**
 * `Hca.route`: sends a write's calls as the signer's HCA, through the first executor that can carry it.
 *
 * **Details**
 *
 * - `sender` is the owner's HCA, deployed or predicted, so planners grant and deploy to it.
 * - `prepare` groups the HCA's steps into `executeByOwner` executions (`batching.ts`) and puts what the owner must
 *   send first in one `hca-setup` step: the HCA's deployment when the executor does not deploy it, the token
 *   approvals its calls need, and funding transfers. MigrationHelper's NameWrapper approval it added is revoked in a
 *   last `hca-cleanup` step. The plan's account becomes the HCA. The first execution of an undeployed HCA whose
 *   executor deploys it opens with the factory's `deploy`, so simulation runs against the account and not empty code.
 * - `send` sends one execution: the owner's wallet sends it for an executor without `send` (`HcaExecutor.owner()`),
 *   otherwise the executor runs its inner calls, and deploys the HCA its own way. References are
 *   `<executor id>:<reference>`, so `status` and a resume find the executor again.
 *
 * @internal
 */
export const makeRoute = (options: Hca.route.Options = {}): Write.Write.Via<HcaError.HcaError> => {
  const executors: ReadonlyArray<HcaExecutor.HcaExecutor<unknown>> = options.executors ?? [ownerExecutor()]
  const { session } = options
  // The executor `prepare` chose; a resumed plan, never prepared here, chooses again.
  let chosen: HcaExecutor.HcaExecutor<unknown> | undefined

  const sender = Effect.fnUntraced(function*(context: Write.Write.Via.Context, ens: Ensforge.Ensforge) {
    const owner = yield* Effect.fromResult(ownerOf(context))
    const contracts = yield* Effect.fromResult(requireHca(ens, context.chainId))

    return predictAddress(contracts, owner)
  })

  const prepare = Effect.fnUntraced(function*(
    plan: Plan.Plan,
    context: Write.Write.Via.Context,
    ens: Ensforge.Ensforge
  ): Effect.fn.Return<Plan.Plan, EnsforgeError.EnsforgeError> {
    const { chainId } = plan
    const owner = yield* Effect.fromResult(ownerOf(context))
    const contracts = yield* Effect.fromResult(requireHca(ens, chainId))
    const account = yield* readAccount(ens, chainId, { owner })
    if (account.deployed && account.problems.length > 0) {
      return yield* new HcaError.HcaError({
        reason: new HcaError.HcaNotVerified({ address: account.address, problems: account.problems }),
        chainId
      })
    }

    const executor = yield* Effect.fromResult(
      chooseExecutor(executors, { session: session !== undefined, deployed: account.deployed, chainId })
    )
    if (session !== undefined) yield* checkSession(ens, contracts, account.address, session)
    const relayed = membersOf(executor).send !== undefined

    const batches = executions(plan.steps)
    const hcaBatches = batches.flatMap((batch) => batch.kind === "hca" ? [batch] : [])
    const requests: ReadonlyArray<HcaExecutor.HcaExecutor.Request> = hcaBatches.map((batch, index) => ({
      chainId,
      hca: account.address,
      owner,
      deployed: account.deployed || index > 0,
      calls: batch.steps.flatMap((step) => step.calls),
      session,
      description: batch.steps.map((step) => step.description).join(", ")
    }))
    const funding = yield* planFunding({
      ens,
      context,
      contracts,
      account,
      plan,
      executor,
      requests,
      funding: options.funding
    })

    const v1 = ens.deployment.v1?.contracts
    const helper = ens.deployment.v2?.migration.migrationHelper
    const approvals = tokenApprovals(requests.flatMap((request) => request.calls), {
      owner,
      hca: account.address,
      baseRegistrar: v1?.baseRegistrar,
      nameWrapper: v1?.nameWrapper,
      migrationHelper: helper
    })
    // An approval the owner gave MigrationHelper before is theirs: it is neither added nor revoked.
    const helperOperator = approvals.helperOperator !== undefined && v1 !== undefined && helper !== undefined &&
        !(yield* readContract(yield* Effect.fromResult(makeReader(ens, {}, { chainId, account: owner })), {
          address: v1.nameWrapper,
          abi: Abis.v1.nameWrapper,
          functionName: "isApprovedForAll",
          args: [owner, helper]
        }))
      ? approvals.helperOperator
      : undefined

    const steps: Array<Plan.Step> = []
    // An executor's executions carry no value: the HCA pays. The owner's wallet sends what the HCA lacks.
    let balance = relayed || valueOf(requests.flatMap((request) => request.calls)) === BigInt(0)
      ? BigInt(0)
      : yield* readBalance(ens, chainId, account.address)
    const deploysItself = !account.deployed && executor.capabilities.deploys
    let index = 0
    for (const batch of batches) {
      if (batch.kind === "signer") {
        steps.push(batch.step)
        continue
      }

      const first = index === 0
      const calls = [...(first ? funding.firstExecutionCalls : []), ...(requests[index]?.calls ?? [])]
      index += 1
      if (session !== undefined) yield* Effect.fromResult(checkSessionCalls(ens, session, calls))

      const execution = executeByOwnerCall(account.address, calls, relayed ? valueOf(calls) : balance)
      balance = balanceAfter(account.address, [execution], balance)
      const [lead] = batch.steps
      const preconditions = batch.steps.flatMap((step) => step.preconditions ?? [])
      steps.push({
        id: batch.steps.map((step) => step.id).join("+"),
        description: batch.steps.map((step) => step.description).join(", "),
        calls: [...(first && deploysItself ? [deployCall(contracts, owner)] : []), execution],
        gas: batch.gas,
        ...(lead?.waitFor === undefined ? {} : { waitFor: lead.waitFor }),
        ...(preconditions.length === 0 ? {} : { preconditions })
      })
    }

    const setup = [
      // Steps the signer sends itself need no HCA.
      ...(!account.deployed && !executor.capabilities.deploys && hcaBatches.length > 0
        ? [deployCall(contracts, owner)]
        : []),
      ...approvals.calls,
      ...(helperOperator === undefined ? [] : [helperOperator]),
      ...funding.setupCalls
    ]
    const withSetup: ReadonlyArray<Plan.Step> = [
      ...(setup.length === 0 ? [] : [{
        id: "hca-setup",
        description: "Set up your HCA",
        calls: setup,
        from: "signer" as const
      }]),
      ...steps,
      ...(helperOperator === undefined || v1 === undefined || helper === undefined ? [] : [{
        id: "hca-cleanup",
        description: "Revoke MigrationHelper's NameWrapper approval",
        calls: [revokeHelperOperator(v1.nameWrapper, helper)],
        from: "signer" as const
      }])
    ]
    const warnings: ReadonlyArray<Plan.Warning> = [
      ...plan.warnings,
      ...(approvals.wrapper
        ? [{
          code: "HCA_WRAPPER_APPROVAL" as const,
          message:
            "Your HCA becomes a NameWrapper operator for your wrapped names; revoke it with Approval.setOperator once done."
        }]
        : []),
      ...funding.warnings
    ]
    chosen = executor

    return {
      ...plan,
      account: account.address,
      steps: withSetup,
      calls: withSetup.flatMap((step) => step.calls),
      warnings,
      deploys: [
        ...plan.deploys,
        ...(account.deployed || hcaBatches.length === 0 ? [] : [{ contract: "hca" as const, address: account.address }])
      ],
      ...(funding.fees.length === 0 ? {} : { fees: [...(plan.fees ?? []), ...funding.fees] })
    }
  })

  const executorFor = Effect.fnUntraced(function*(context: Write.Write.Via.Context, ens: Ensforge.Ensforge) {
    if (chosen !== undefined) return chosen

    const owner = yield* Effect.fromResult(ownerOf(context))
    const account = yield* readAccount(ens, context.chainId, { owner })

    return yield* Effect.fromResult(
      chooseExecutor(executors, {
        session: session !== undefined,
        deployed: account.deployed,
        chainId: context.chainId
      })
    )
  })

  const send = Effect.fnUntraced(function*(
    step: Plan.Step,
    context: Write.Write.Via.Context,
    ens: Ensforge.Ensforge
  ): Effect.fn.Return<string, EnsforgeError.EnsforgeError> {
    const executor = yield* executorFor(context, ens)
    const contracts = yield* Effect.fromResult(requireHca(ens, context.chainId))
    const executionCalls = step.calls.filter(({ to }) => !isAddressEqual(to, contracts.factory))
    const [call] = executionCalls
    const calls = call === undefined || executionCalls.length > 1 ? undefined : Result.getSuccess(innerCalls(call))
    if (call === undefined || calls === undefined || calls._tag === "None") {
      return yield* new HcaError.HcaError({
        reason: new HcaError.HcaExecutionFailed({
          executor: executor.id,
          detail: `step "${step.id}" is not one HCA execution`
        }),
        chainId: context.chainId
      })
    }

    const members = membersOf(executor)
    if (members.send === undefined) {
      const signer = yield* resolveSigner(ens, context.chainId, context.walletClient?.account ?? context.account)
      const sent = yield* sendSequential(
        {
          client: context.publicClient,
          signer,
          chainId: context.chainId,
          context: { operation: "Hca.route", chainId: context.chainId, account: signer.address }
        },
        [call],
        undefined,
        () => Effect.void
      )

      return `${executor.id}:${sent.hashes.at(-1) ?? "0x"}`
    }

    const owner = yield* Effect.fromResult(ownerOf(context))
    const account = yield* readAccount(ens, context.chainId, { owner })
    const reference = yield* members.send(
      {
        chainId: context.chainId,
        hca: call.to,
        owner,
        deployed: account.deployed,
        calls: calls.value,
        session,
        description: step.description
      },
      context,
      ens
    )

    return `${executor.id}:${reference}`
  })

  const status = Effect.fnUntraced(function*(
    reference: string,
    context: Write.Write.Via.Context,
    ens: Ensforge.Ensforge,
    timeout?: number
  ): Effect.fn.Return<Write.Write.Via.Status, EnsforgeError.EnsforgeError> {
    const separator = reference.indexOf(":")
    const id = reference.slice(0, separator)
    const own = reference.slice(separator + 1)
    const executor = Arr.findFirst([...executors, ownerExecutor()], (candidate) => candidate.id === id)
    if (separator === -1 || executor._tag === "None") {
      return yield* new HcaError.HcaError({
        reason: new HcaError.HcaExecutionFailed({
          executor: id,
          detail: `no executor of the route sent ${reference}; resume with the route that sent it`
        }),
        chainId: context.chainId
      })
    }

    const members = membersOf(executor.value)
    if (members.send !== undefined) {
      return members.status === undefined ? { status: "success", hashes: [] } : yield* members.status(own, context, ens)
    }

    if (!isHex(own)) return { status: "failed", reason: `${own} is not a transaction hash` }

    // Waits as a send without a route does: a speed-up in the wallet stands in for the execution, a cancellation fails.
    const receipts = yield* receiptsOf(
      {
        client: context.publicClient,
        context: { operation: "Hca.route", chainId: context.chainId, account: context.account },
        timeout
      },
      [own],
      1
    )

    return { status: "success", hashes: receipts.map((receipt) => receipt.transactionHash) }
  })

  // Its own failures are `HcaError`s; the others (`WalletError`, `ChainError`, an executor's) are among every routed
  // send's already, or the executors' types add them (`Hca.route`).
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return makeVia<EnsforgeError.EnsforgeError>({ id: "hca", sender, prepare, send, status }) as Write.Write.Via<
    HcaError.HcaError
  >
}
