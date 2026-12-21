/**
 * @title Composing writes
 *
 * Writes are values: making one sends nothing. Pass several to
 * `Write.prepare` or `Write.send` as a tuple and ensforge merges them into one
 * plan. A wallet with atomic EIP-5792 bundles gets its steps as one bundle.
 */
import type { Ensforge as Client } from "@ensforge/sdk"
import { Ensforge, Name, PrimaryName, Records, Write } from "@ensforge/sdk/effect"
import { Effect } from "effect"

// A profile setup screen: the records and the primary name, in one plan.
const setUpProfile = Effect.fn("setUpProfile")(function*(name: string, description: string) {
  // Plan for the name's owner. In an application this is the connected
  // account, the client's `account`, and needs no option.
  const { owner } = yield* Name.get({ name })
  if (owner === null) return yield* Effect.fail(new Error(`${name} has no owner`))

  const writes = [
    Records.set({ name, texts: { description } }),
    PrimaryName.set({ name })
  ] as const

  // `prepare` plans against the current state without sending. Show
  // `plan.steps` and `plan.warnings` on a review screen, then pass the plan to
  // `Write.send`. Sending a tuple directly prepares and sends in one call.
  return yield* Write.prepare(writes, { account: owner })
})

export const program = (ens: Client.Ensforge, name: string) =>
  setUpProfile(name, "Builder of things").pipe(
    Effect.map((plan) => ({ operation: plan.operation, steps: plan.steps.length, touches: plan.touches })),
    Effect.provideService(Ensforge.Ensforge, ens),
    Effect.runPromise
  )
