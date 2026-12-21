/**
 * @title Keeping progress across reloads
 *
 * Give the client a storage that outlives the page, so a write interrupted by
 * a reload can resume. `Plan.Storage` is a Promise interface: any store fits.
 */
import { Ensforge, Plan } from "@ensforge/sdk"
import { http } from "viem"
import { mainnet } from "viem/chains"

export const program = async () => {
  // In a browser, keep progress in `localStorage` under one key. Its methods
  // reject where `localStorage` is unavailable, such as Node without a storage
  // file; saving progress is best effort, so that never fails a write.
  const browser = Ensforge.make({
    chain: mainnet,
    transports: { [mainnet.id]: http(process.env["MAINNET_RPC_URL"]) },
    storage: Plan.localStorage("my-app:plans")
  })

  // On a server, keep progress in your own store: a database, a key-value
  // store, a `fetch` API. `Plan.toJson` and `Plan.progressFromJsonUnsafe` turn
  // progress into text and back.
  const rows = new Map<string, string>()
  const storage: Plan.Storage = {
    get: async (id) => {
      const row = rows.get(id)
      return row === undefined ? undefined : Plan.progressFromJsonUnsafe(row)
    },
    set: async (progress) => {
      rows.set(progress.plan.id, Plan.toJson(progress))
    },
    delete: async (id) => {
      rows.delete(id)
    },
    list: async () => [...rows.values()].map(Plan.progressFromJsonUnsafe)
  }
  const server = Ensforge.make({
    chain: mainnet,
    transports: { [mainnet.id]: http(process.env["MAINNET_RPC_URL"]) },
    storage
  })

  // Without `storage`, progress is kept in memory for the process only.
  return { browser, server }
}
