import * as Predicate from "effect/Predicate"

// Reading errors ensforge didn't make (viem's, ox's, a wallet's): their cause chain and typed fields, without
// `instanceof`, so any copy or major of those libraries works.

/**
 * `error` and the causes it wraps, outermost first, at most 16 deep.
 *
 * @internal
 */
export const causes = function*(error: unknown): Generator<unknown> {
  let current = error
  for (let depth = 0; depth < 16 && current !== undefined && current !== null; depth++) {
    yield current
    current = Predicate.hasProperty(current, "cause") ? current.cause : undefined
  }
}

/**
 * The first of `error` and its causes that passes `predicate`.
 *
 * @internal
 */
export const findCause = (error: unknown, predicate: (cause: unknown) => boolean): unknown => {
  for (const cause of causes(error)) {
    if (predicate(cause)) return cause
  }

  return undefined
}

/**
 * `error[key]` when it passes `guard`.
 *
 * @internal
 */
export const field = <A>(error: unknown, key: string, guard: (u: unknown) => u is A): A | undefined =>
  Predicate.hasProperty(error, key) && guard(error[key]) ? error[key] : undefined

/**
 * Whether `error` is named one of `names`: how viem's and ox's error classes are told apart.
 *
 * @internal
 */
export const isNamed = (error: unknown, names: ReadonlyArray<string>): boolean => {
  const name = field(error, "name", Predicate.isString)

  return name !== undefined && names.includes(name)
}

/**
 * Whether a value is a viem or ox error: both extend their `BaseError`, which sets a string `shortMessage` and
 * `version` (viem's is the bare version, ox's is `ox@<version>`).
 *
 * @internal
 */
export const isForeign = (u: unknown): boolean =>
  Predicate.isError(u) && field(u, "shortMessage", Predicate.isString) !== undefined
  && field(u, "version", Predicate.isString) !== undefined
