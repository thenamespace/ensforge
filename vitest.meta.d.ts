// The catalog case ids a test covers, read by `pnpm coverage:ledger` from the literal in each test's options.
import type * as Vitest from "vitest"

declare module "vitest" {
  interface TaskMeta {
    readonly cases?: ReadonlyArray<string> | undefined
  }
}

export type TaskMeta = Vitest.TaskMeta
