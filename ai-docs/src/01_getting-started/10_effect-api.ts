/**
 * @title Using the Effect API
 *
 * The same reads with `@ensforge/sdk/effect`, for applications written with
 * Effect. Each function returns an `Effect` that needs the `Ensforge` service
 * and fails with typed errors.
 */
import type { Ensforge as Client } from "@ensforge/sdk"
import { Ensforge, Records } from "@ensforge/sdk/effect"
import { Effect } from "effect"

// Where a name's ETH address stands. With `strict`, a read fails instead of
// answering `null`, so the caller can tell a name without a resolver from a
// name whose record is not set.
const addressOf = (name: string) =>
  Records.getAddress({ name, strict: true }).pipe(
    Effect.map((address) => ({ _tag: "Resolved", address }) as const),
    Effect.catchReasons("ResolverError", {
      ResolverNotFound: () => Effect.succeed({ _tag: "NoResolver" } as const),
      RecordNotFound: () => Effect.succeed({ _tag: "NoAddress" } as const)
    })
  )

// An Effect application provides the client once at its entry point, with
// `Ensforge.layer(options)`. This program reuses the client the caller passes.
export const program = (ens: Client.Ensforge, name: string) =>
  Effect.gen(function*() {
    const address = yield* addressOf(name)
    const records = yield* Records.get({ name, texts: ["url"] })

    return { address, url: records.texts.url }
  }).pipe(
    Effect.provideService(Ensforge.Ensforge, ens),
    Effect.runPromise
  )
