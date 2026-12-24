import { withAccountChanges } from "@ensforge/sdk/internal/ensforge/accountChanges"
import { make } from "@ensforge/sdk/internal/ensforge/ensforge"
import * as Result from "effect/Result"
import type { Address } from "viem"
import { mainnet } from "viem/chains"

/**
 * A client whose wallet switches accounts on its own, as `Wagmi.fromConfig` makes one, and how to switch it.
 *
 * @internal
 */
export const switchingClient = (first: Address) => {
  let account = first
  const listeners = new Set<() => void>()
  const client = withAccountChanges(
    Result.getOrThrow(make({ chain: mainnet }, { currentAccount: () => account })),
    (listener) => {
      listeners.add(listener)

      return () => listeners.delete(listener)
    }
  )
  const switchTo = (next: Address) => {
    account = next
    for (const listener of listeners) listener()
  }

  return { client, switchTo }
}
