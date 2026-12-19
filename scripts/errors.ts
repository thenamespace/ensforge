import * as Schema from "effect/Schema"

/** A check found problems; each is one line for the report. */
export class CheckFailed extends Schema.TaggedError<
  CheckFailed,
  { readonly brand: unique symbol }
>()("CheckFailed", {
  check: Schema.String,
  problems: Schema.Array(Schema.String)
}) {}

/** A tool the CLI runs (pnpm, tsc, dprint, publint, attw, a bundler, a packed bin) failed or could not start. */
export class ToolFailed extends Schema.TaggedError<ToolFailed, { readonly brand: unique symbol }>()(
  "ToolFailed",
  {
    tool: Schema.String,
    output: Schema.String
  }
) {}

/** The package or repository is not set up as the CLI expects. */
export class SetupError extends Schema.TaggedError<SetupError, { readonly brand: unique symbol }>()(
  "SetupError",
  {
    message: Schema.String
  }
) {}
