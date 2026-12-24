// @vitest-environment jsdom
import { assert, describe, it } from "@effect/vitest"
import { Plan } from "@ensforge/sdk"

const progress = (id: string): Plan.Progress => ({
  plan: {
    id,
    operation: "Records.set",
    chainId: 1,
    steps: [],
    calls: [],
    requirements: [],
    warnings: [{ code: "NOT_ATOMIC", message: "" }],
    deploys: []
  },
  status: "pending",
  submitted: {},
  bundles: {},
  references: {},
  updatedAt: 1
})

describe("Plan.localStorage", () => {
  it("lists the plans it can read when another version of ensforge wrote one", async () => {
    const storage = Plan.localStorage("plans")
    await storage.set(progress("readable"))
    await storage.set(progress("newer"))
    const saved = JSON.parse(localStorage.getItem("plans") ?? "{}") as Record<string, string>
    const newer = saved["newer"]!.replace("NOT_ATOMIC", "FROM_A_LATER_VERSION")
    localStorage.setItem("plans", JSON.stringify({ ...saved, newer }))

    const listed = await storage.list()

    assert.deepStrictEqual(listed, [progress("readable")])
  })
})
