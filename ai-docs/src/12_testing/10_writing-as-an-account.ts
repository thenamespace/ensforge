/**
 * @title Writing as a dev account
 *
 * Sign as the account a fixture belongs to. A dev account is a local viem
 * account, so a client made with it signs through the devnet's RPC. Each test
 * runs in a snapshot that is reverted afterwards.
 */
import { Ensforge, Records, Write } from "@ensforge/sdk"
import { Accounts } from "@ensforge/testing"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // In a test, make the client with `DevnetClient.make(l1, { account: Accounts.alice })`.
  // This body only has the devnet client, so it makes Alice's client from its
  // viem client and deployment.
  const alice = Ensforge.fromViem(Ensforge.viemClient(ens), {
    deployment: ens.deployment,
    account: Accounts.alice,
    publicRpc: false
  })

  const result = await Write.send(alice, Records.set({ name, texts: { url: "https://example.com" } }))

  // The write is mined on the devnet: read it back.
  const url = await Records.getText(alice, { name, key: "url" })
  if (url !== "https://example.com") throw new Error("The record was not set")

  return result.hash
}
