import type { Write as Writes } from "@ensforge/sdk"
import { Name, Permission, Records, Resolver, Subname, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import type { Address } from "viem"

import { SequenceFailure } from "../model/command.ts"
import { sameAddress, targetsOf } from "../model/model.ts"
import { actorNames, type World } from "../model/world.ts"
import type { Sampler } from "./sample.ts"

// Each checked operation, with the write that performs it.
const operations: ReadonlyArray<{
  readonly operation: Permission.Operation
  readonly write: (name: string, to: Address) => Writes.Write.Any
}> = [
  { operation: "transfer", write: (name, to) => Name.transfer({ name, to }) },
  { operation: "setResolver", write: (name) => Resolver.set({ name, resolver: null }) },
  { operation: "manageSubnames", write: (name) => Subname.create({ name: `oracle.${name}` }) },
  {
    operation: { record: "text", key: "url" },
    write: (name) => Records.set({ name, texts: { url: "https://oracle.example" } })
  }
]

const isAuthorization = (error: unknown) => (error as { readonly _tag?: string })._tag === "AuthorizationError"

/**
 * Whether simulating `write` as `account` succeeds. The account's own plan is simulated; when ensforge refuses to plan
 * it for `account` (its pre-sign check), the holder's plan is, so the chain decides.
 *
 * @internal
 */
export const simulates = (world: World, write: Writes.Write.Any, account: Address, holder: Address | null) =>
  Effect.gen(function*() {
    const own = yield* Effect.result(Write.prepare(write, { account }))
    const plan = Result.isFailure(own) && isAuthorization(own.failure) && holder !== null
      ? yield* Effect.result(Write.prepare(write, { account: holder }))
      : own
    if (Result.isFailure(plan)) return { ok: false, detail: `planning failed ${plan.failure.code}` }

    const simulation = yield* Effect.result(Write.simulate(plan.success, { account }))
    if (Result.isFailure(simulation)) return { ok: false, detail: `simulating failed ${simulation.failure.code}` }

    const failed = simulation.success.steps.find((step) => !step.ok)

    return { ok: simulation.success.ok, detail: failed?.error?.code ?? "a step failed" }
  }).pipe(Effect.provideContext(world.reader))

/**
 * The permission oracle: for a sampled name, operation and account, `Permission.check` allows the operation exactly
 * when simulating the write that performs it succeeds.
 *
 * @internal
 */
export const permissionOracle = Effect.fnUntraced(function*(world: World, choose: Sampler) {
  const name = choose(targetsOf(world))
  const actor = choose(actorNames)
  const { operation, write } = choose(operations)
  const account = world.actors[actor].address

  const check = yield* Permission.check({ name, operation, account }).pipe(Effect.provideContext(world.reader))
  // The engine cannot tell (an unknown resolver), or the operation does not apply to the name (`manageSubnames` on an
  // ENSv2 name, a record with no resolver): nothing to compare.
  if (check.allowed === null || (!check.allowed && check.error === null)) return

  const state = yield* Name.get({ name }).pipe(Effect.provideContext(world.reader))
  // A transfer to someone who already holds the name is refused as input, whoever sends it.
  const holders = [state.owner, state.manager, state.registrant]
  const recipients = actorNames.filter((candidate) =>
    candidate !== actor &&
    !holders.some((holder) => holder !== null && sameAddress(holder, world.actors[candidate].address))
  )
  // The other actors split the name's roles between them: nobody to send it to.
  if (recipients.length === 0) return

  const other = world.actors[choose(recipients)].address
  const simulated = yield* simulates(world, write(name, other), account, state.owner ?? state.manager)
  if (check.allowed === simulated.ok) return

  return yield* new SequenceFailure({
    message: `Permission.check(${name}, ${JSON.stringify(operation)}, ${actor}) is ${
      check.allowed ? `allowed (${check.via})` : `refused (${check.error?.code ?? check.detail ?? "no error"})`
    }, but simulating the write ${simulated.ok ? "succeeds" : `fails: ${simulated.detail}`}`
  })
})
