import { assert, describe, it } from "@effect/vitest"
import * as Abis from "@ensforge/contracts/Abis"
import { HcaExecutor } from "@ensforge/sdk"
import { tokenApprovals } from "@ensforge/sdk/internal/hca/approvals"
import { chooseExecutor } from "@ensforge/sdk/internal/hca/route"
import * as Result from "effect/Result"
import { encodeFunctionData } from "viem"

const owner = "0x00000000000000000000000000000000000000a1" as const
const hca = "0x00000000000000000000000000000000000000c1" as const
const baseRegistrar = "0x00000000000000000000000000000000000000b1" as const
const nameWrapper = "0x00000000000000000000000000000000000000b2" as const
const migrationHelper = "0x00000000000000000000000000000000000000b3" as const
const relayer = HcaExecutor.make({
  id: "relayer",
  capabilities: { sessions: true, sponsorship: true, deploys: false },
  send: async () => "1"
})
const intents = HcaExecutor.make({
  id: "intents",
  capabilities: { sessions: true, sponsorship: true, deploys: true },
  send: async () => "1"
})

describe("Hca.route", () => {
  it("chooses the first executor, or for a session the first that sends sessions and deploys an undeployed HCA", () => {
    const executors = [HcaExecutor.owner(), relayer, intents]
    const chosen = (session: boolean, deployed: boolean) =>
      Result.map(chooseExecutor(executors, { session, deployed, chainId: 1 }), ({ id }) => id)

    assert.deepStrictEqual(chosen(false, false), Result.succeed("owner"))
    assert.deepStrictEqual(chosen(true, true), Result.succeed("relayer"))
    assert.deepStrictEqual(chosen(true, false), Result.succeed("intents"))
  })

  it("fails HcaExecutorUnsupported with what the write needs when no executor fits", () => {
    const result = chooseExecutor([HcaExecutor.owner(), relayer], { session: true, deployed: false, chainId: 1 })

    assert.isTrue(Result.isFailure(result))
    if (Result.isFailure(result)) {
      assert.strictEqual(result.failure.reason._tag, "HcaExecutorUnsupported")
      assert.deepInclude(result.failure.reason, {
        needs: ["sessions", "send", "deploys"],
        executors: ["owner", "relayer"]
      })
    }
  })

  it("approves the HCA for the owner's tokens it moves, and MigrationHelper for the names it migrates", () => {
    const transfer = {
      to: baseRegistrar,
      data: encodeFunctionData({
        abi: Abis.v1.baseRegistrar,
        functionName: "transferFrom",
        args: [owner, "0x00000000000000000000000000000000000000d1", 7n]
      }),
      value: 0n
    }
    const wrapped = {
      to: nameWrapper,
      data: encodeFunctionData({
        abi: Abis.v1.nameWrapper,
        functionName: "safeTransferFrom",
        args: [owner, "0x00000000000000000000000000000000000000d1", 8n, 1n, "0x"]
      }),
      value: 0n
    }
    const entry = { label: "alice", owner, subregistry: owner, resolver: owner }
    const migrate = {
      to: migrationHelper,
      data: encodeFunctionData({
        abi: Abis.v2.migrationHelper,
        functionName: "migrate",
        args: [[entry], [[entry]], [], []]
      }),
      value: 0n
    }

    const approvals = tokenApprovals([transfer, wrapped, wrapped, migrate], {
      owner,
      hca,
      baseRegistrar,
      nameWrapper,
      migrationHelper
    })

    assert.deepStrictEqual(approvals.calls.map(({ to }) => to), [baseRegistrar, nameWrapper, baseRegistrar])
    assert.isTrue(approvals.wrapper)
    assert.strictEqual(approvals.helperOperator?.to, nameWrapper)
  })
})
