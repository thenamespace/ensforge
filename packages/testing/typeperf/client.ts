// An app's chain test: a client on the Mainnet devnet, and a fixture read with it.
import { Name } from "@ensforge/sdk"
import { Accounts, DevnetClient, EnsDevnet } from "@ensforge/testing"
import { devnetTest } from "devnet/vitest"

const test = devnetTest(EnsDevnet.Mainnet)

export const reads = test("reads a fixture", async ({ l1 }) => {
  const fixture = await l1.fixtures.byId("v1.unwrapped")

  await Name.get(DevnetClient.make(l1, { account: Accounts.alice }), { name: fixture.name })
})
