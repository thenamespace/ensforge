/**
 * @title Retrying failures that can pass on a second try
 *
 * Retry a call only when its error says `isRetryable`, with a growing delay.
 * Every other failure, such as a missing record or a revert, fails the same
 * way again, so it is thrown at once.
 */
import { type Ensforge, EnsforgeError, Records } from "@ensforge/sdk"

const withRetries = async <A>(call: () => Promise<A>, attempts = 3): Promise<A> => {
  for (let attempt = 1;; attempt++) {
    try {
      return await call()
    } catch (error) {
      const retryable = EnsforgeError.isEnsforgeError(error) && error.isRetryable
      if (!retryable || attempt === attempts) throw error

      // 500 ms, then 1 s. A rate-limited provider needs the pause most.
      await new Promise((resolve) => setTimeout(resolve, 250 * 2 ** attempt))
    }
  }
}

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // viem's `http` transport already retries each RPC request (`retryCount`),
  // and the indexers retry theirs. This loop retries the whole read, which
  // helps with a rate limit that lasts longer than those retries.
  const records = await withRetries(() => Records.get(ens, { name, texts: ["description"], addresses: ["eth"] }))

  return { description: records.texts.description, eth: records.addresses.eth }
}
