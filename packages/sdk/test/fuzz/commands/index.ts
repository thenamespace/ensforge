import type * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import type { Run } from "../model/command.ts"
import { Operator, operator, role, RoleCommand } from "./access.ts"
import { subname, SubnameCommand } from "./hierarchy.ts"
import { Migrate, migrate } from "./migration.ts"
import { Register, register, Renew, renew, Transfer, transfer, Wait, wait } from "./names.ts"
import { primary, PrimaryCommand } from "./primary.ts"
import { SetResolver, setResolver, SetText, setText } from "./records.ts"
import { wrapper, WrapperCommand } from "./wrapper.ts"

/**
 * Every command a sequence can hold, as JSON data.
 *
 * @internal
 */
export const Command = Schema.Union([
  Register,
  Renew,
  Transfer,
  Wait,
  SetText,
  SetResolver,
  RoleCommand,
  Operator,
  SubnameCommand,
  WrapperCommand,
  PrimaryCommand,
  Migrate
])

/**
 * @internal
 */
export type Command = typeof Command.Type

/**
 * Runs one command against the chain, checking its outcome against the model, and returns the model after it.
 *
 * @internal
 */
type Ran = ReturnType<
  | typeof register
  | typeof renew
  | typeof transfer
  | typeof wait
  | typeof setText
  | typeof setResolver
  | typeof role
  | typeof operator
  | typeof subname
  | typeof wrapper
  | typeof primary
  | typeof migrate
>

export const runCommand = (
  run: Run,
  command: Command
): Effect.Effect<Effect.Success<Ran>, Effect.Error<Ran>, Effect.Services<Ran>> => {
  switch (command.kind) {
    case "register":
      return register(run, command)
    case "renew":
      return renew(run, command)
    case "transfer":
      return transfer(run, command)
    case "wait":
      return wait(run, command)
    case "setText":
      return setText(run, command)
    case "setResolver":
      return setResolver(run, command)
    case "role":
      return role(run, command)
    case "operator":
      return operator(run, command)
    case "subname":
      return subname(run, command)
    case "wrapper":
      return wrapper(run, command)
    case "primary":
      return primary(run, command)
    case "migrate":
      return migrate(run, command)
  }
}
