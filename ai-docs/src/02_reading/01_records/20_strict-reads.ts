/**
 * @title Failing when a record is not set
 *
 * Pass `strict: true` when a missing record is an error, such as before
 * sending funds. The read rejects with a `ResolverError` whose `reason` says
 * what is missing, and the result type drops `null`.
 */
import { type Ensforge, Records, ResolverError } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  try {
    // The type is `Address`, not `Address | null`.
    const address = await Records.getAddress(ens, { name, strict: true })

    return { _tag: "Resolved", address } as const
  } catch (error) {
    // Rethrow everything this code does not handle, such as an RPC failure.
    if (!ResolverError.isResolverError(error)) throw error

    switch (error.reason._tag) {
      case "ResolverNotFound":
        return { _tag: "NoResolver" } as const
      case "RecordNotFound":
        return { _tag: "NoAddress" } as const
      default:
        throw error
    }
  }
}
