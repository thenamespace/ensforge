/**
 * @title Handling typed errors
 *
 * Effect functions fail with the same error classes the Promise API rejects
 * with, in the error channel. Catch a family with `Effect.catchTag`, its
 * reasons with `Effect.catchReason` or `Effect.catchReasons`, and retry what
 * `isRetryable` marks.
 */
import type { Ensforge as Client } from "@ensforge/sdk"
import { Ensforge, PrimaryName, Records } from "@ensforge/sdk/effect"
import { Effect, Schedule } from "effect"

// Where to send funds for a name, or why there is nowhere.
const recipientOf = (name: string) =>
  Records.getAddress({ name, strict: true }).pipe(
    // Retry before catching: only a timeout, a rate limit or another failure
    // that can pass on a second try is retried, twice, with a growing delay.
    Effect.retry({
      while: (error) => error.isRetryable,
      times: 2,
      schedule: Schedule.exponential("200 millis")
    }),
    Effect.map((address) => ({ _tag: "Recipient", address }) as const),
    // Several reasons of one family. Its other reasons stay in the error type.
    Effect.catchReasons("ResolverError", {
      ResolverNotFound: () => Effect.succeed({ _tag: "NoResolver" } as const),
      RecordNotFound: () => Effect.succeed({ _tag: "NoAddress" } as const)
    }),
    // A whole family. `hint` says what to do about it.
    Effect.catchTag("InputError", (error) => Effect.succeed({ _tag: "Invalid", hint: error.hint } as const))
  )

export const program = (ens: Client.Ensforge, name: string) =>
  Effect.gen(function*() {
    const recipient = yield* recipientOf(name)
    if (recipient._tag !== "Recipient") return { recipient, primaryName: null }

    // One reason: an address without a primary name is `null` here, while a
    // name that does not resolve back (`PrimaryNameMismatch`) still fails.
    const primaryName = yield* PrimaryName.get({ address: recipient.address, strict: true }).pipe(
      Effect.catchReason("ResolverError", "PrimaryNameNotSet", () => Effect.succeed(null))
    )

    return { recipient, primaryName }
  }).pipe(
    Effect.provideService(Ensforge.Ensforge, ens),
    Effect.runPromise
  )
