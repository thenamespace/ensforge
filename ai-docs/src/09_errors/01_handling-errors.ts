/**
 * @title Handling errors by family and reason
 *
 * Narrow a rejection on the family's `_tag`, then on `reason._tag`, and fall
 * back to the fields every ensforge error shares. Rethrow what ensforge did not
 * raise.
 */
import { type Ensforge, EnsforgeError, Records } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  try {
    // `strict` turns a missing resolver or record into a `ResolverError`, so
    // the catch block sees every reason the lookup can fail.
    const address = await Records.getAddress(ens, { name, strict: true })

    return { _tag: "Resolved", address } as const
  } catch (error) {
    // Anything else is a bug in this code, not a lookup failure.
    if (!EnsforgeError.isEnsforgeError(error)) throw error

    // `_tag` names the family. TypeScript narrows `error` and its `reason`.
    if (error._tag === "ResolverError") {
      switch (error.reason._tag) {
        case "ResolverNotFound":
          return { _tag: "NoResolver" } as const
        case "RecordNotFound":
          return { _tag: "NoAddress" } as const
      }
    }
    if (error._tag === "InputError" && error.reason._tag === "InvalidName") {
      return { _tag: "InvalidName" } as const
    }

    // Every family has the same fields. `isRetryable` is true for failures that
    // can pass on a second try, such as an RPC timeout. `shortMessage` and
    // `hint` are written for people; `code` is stable for logs and metrics, and
    // `message` holds the full report with the docs URL and the version.
    return {
      _tag: "Failed",
      code: error.code,
      retryable: error.isRetryable,
      message: error.shortMessage,
      hint: error.hint
    } as const
  }
}
