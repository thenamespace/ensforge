/**
 * @title Cancelling a read
 *
 * Pass an `AbortSignal` as `signal`. An aborted call rejects with
 * `signal.reason` and stops its requests. Use it to drop a lookup the user no
 * longer waits for, or to bound how long a call may take.
 */
import { type Ensforge, PrimaryName, Records } from "@ensforge/sdk"

// A search box: each keystroke starts a lookup and cancels the one before.
let pending: AbortController | undefined

export const lookup = async (ens: Ensforge.Ensforge, name: string) => {
  pending?.abort()
  const controller = new AbortController()
  pending = controller

  try {
    return await Records.getAddress(ens, { name, signal: controller.signal })
  } catch (error) {
    // A cancelled lookup is not a failure: a newer one replaced it.
    if (controller.signal.aborted) return undefined
    throw error
  }
}

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // The second lookup cancels the first, which resolves `undefined`.
  const [cancelled, address] = await Promise.all([lookup(ens, name), lookup(ens, name)])

  // A deadline: `AbortSignal.timeout` aborts after 10 seconds, and the call
  // rejects with a `TimeoutError` DOMException.
  const primaryName = address === null || address === undefined
    ? null
    : await PrimaryName.get(ens, { address, signal: AbortSignal.timeout(10_000) })

  return { cancelled: cancelled === undefined, address, primaryName }
}
