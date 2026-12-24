import * as Ensforge from "@ensforge/sdk/Ensforge"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Predicate from "effect/Predicate"

// The sdk sets the same key on clients whose wallet switches accounts (`internal/ensforge/accountChanges.ts`).
const AccountChanges = "~@ensforge/sdk/Ensforge/accountChanges" as const

/**
 * How to hear that a client's account switched, such as a wagmi connection's; `undefined` for a client whose account
 * is fixed.
 *
 * @internal
 */
export const accountChanges = (
  client: Ensforge.Ensforge
): ((listener: () => void) => () => void) | undefined =>
  Predicate.hasProperty(client, AccountChanges)
    ? client[AccountChanges] as (listener: () => void) => () => void
    : undefined

/**
 * Runs reads only while `client` keeps the account it has when this is called, the one they are cached under: a switch
 * interrupts a read, and it waits for the account to return, so no account's answer is cached for another.
 *
 * @internal
 */
export const whileAccount = (
  client: Ensforge.Ensforge
): <A, E, R>(read: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R> => {
  const subscribe = accountChanges(client)
  if (subscribe === undefined) return (read) => read

  const key = Ensforge.cacheKey(client)
  const until = (current: boolean) =>
    Effect.callback<void>((resume) => {
      const check = () => {
        if ((Ensforge.cacheKey(client) === key) === current) resume(Effect.void)
      }
      const unsubscribe = subscribe(check)
      check()

      return Effect.sync(unsubscribe)
    })

  return <A, E, R>(read: Effect.Effect<A, E, R>) =>
    Effect.andThen(until(true), Effect.raceFirst(Effect.as(until(false), Option.none<A>()), Effect.asSome(read)))
      .pipe(
        Effect.repeat({ until: Option.isSome }),
        // `repeat` ends on the first `Some`.
        Effect.map((answer) => (answer as Option.Some<A>).value)
      )
}
