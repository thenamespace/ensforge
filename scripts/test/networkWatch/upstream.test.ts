import { assert, describe, it } from "@effect/vitest"

import { deploymentChanges, watchedDeployments } from "../../networkWatch/upstream.ts"

describe("deploymentChanges", () => {
  it("keeps the files under the watched deployment folders, dated redeploy folders included", () => {
    const changes = deploymentChanges(
      [
        { filename: "contracts/deployments/mainnet-adhoc-redeploy-20261220/ETHRegistry.json", status: "added" },
        { filename: "contracts/deployments/sepolia/RootRegistry.json", status: "modified" },
        { filename: "contracts/deployments/devnet/RootRegistry.json", status: "added" },
        { filename: "contracts/src/registry/ETHRegistry.sol", status: "modified" }
      ],
      watchedDeployments["contracts-v2"].folders
    )

    assert.deepStrictEqual(changes, [
      "added contracts/deployments/mainnet-adhoc-redeploy-20261220/ETHRegistry.json",
      "modified contracts/deployments/sepolia/RootRegistry.json"
    ])
  })
})
