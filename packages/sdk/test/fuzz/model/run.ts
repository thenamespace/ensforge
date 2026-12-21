import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Snapshot } from "devnet/effect"
import * as Effect from "effect/Effect"

import { type Command, runCommand } from "../commands/index.ts"
import { invariants } from "../invariants/index.ts"
import { SequenceFailure, type Tally } from "./command.ts"
import { initialModel } from "./sync.ts"
import { makeWorld } from "./world.ts"

const atStep = (step: string, command: Command) => <E>(error: E | SequenceFailure): E | SequenceFailure =>
  error instanceof SequenceFailure
    ? new SequenceFailure({ message: `${step} (${JSON.stringify(command)}): ${error.message}` })
    : error

// Every sequence starts with two registrations, so most commands meet live names rather than free ones. They run
// before the generated commands and are not part of them, so shrinking and the corpus hold only what was generated.
const setup: ReadonlyArray<Command> = [
  { kind: "register", name: 0, actor: 0, years: 1, url: true },
  { kind: "register", name: 1, actor: 1, years: 2, url: false }
]

/**
 * Runs the setup registrations, then `commands`, from the seeded state, checking each against the model's prediction and every invariant after it,
 * in a snapshot of the devnet that is reverted afterwards. Fails with the first `SequenceFailure`; a failure of the
 * devnet itself is a defect, not a finding to shrink.
 *
 * @internal
 */
export const runSequence = Effect.fnUntraced(
  function*(tally: Tally, commands: ReadonlyArray<Command>) {
    const world = yield* makeWorld
    let model = yield* initialModel(world)

    const steps = [
      ...setup.map((command, index) => ({ label: `setup ${index}`, command })),
      ...commands.map((command, index) => ({ label: `step ${index}`, command }))
    ]
    for (const [step, { command, label }] of steps.entries()) {
      const next = yield* runCommand({ world, tally, model }, command).pipe(Effect.mapError(atStep(label, command)))
      const block = yield* world.l1.use((client) => client.getBlock())
      model = { ...next, now: block.timestamp }

      yield* invariants(world, model, step, command).pipe(Effect.mapError(atStep(label, command)))
    }
  },
  Effect.scoped,
  Snapshot.isolated(Mainnet),
  Effect.catch((error) => error instanceof SequenceFailure ? Effect.fail(error) : Effect.die(error))
)
