# Progress and resume

A send saves its progress after every submission, so an interrupted write resumes instead of sending twice.

- The client's `storage` keeps progress: `Plan.memoryStorage()` by default, `Plan.localStorage(key)` in a browser, or
  any object with `get`, `set`, `delete` and `list`. A store that fails never fails the write.
- An error from a send carries the plan's id in `planId` once the plan was saved.
- `Write.getProgress(ens, { id })` reads one plan's progress: its status (`pending`, `completed` or `failed`) and the
  transaction hashes of the steps submitted. `Write.listProgress` lists them, filtered by `account` and `status`.
- `Write.resume(ens, { id })` confirms the submitted steps, waits for a pending one, and sends the rest. When it cannot
  read whether a submitted step landed, it fails instead of sending the step again. A plan sent through a route resumes
  only with the same `via`.
- Nothing locks a plan: resume it in one place at a time, or a step can be sent twice.
- `Write.reconcile(ens, { id, step, hash })` records a transaction sent for a step outside ensforge, so resuming
  confirms it instead of sending the step again.

## Resuming writes left pending

List the plans an account left pending, such as after a reload in the middle
of a registration, and resume each one. Resuming confirms the steps already
submitted and sends only the rest.

```ts
import { type Ensforge, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge) => {
  // Progress is saved to the client's `storage` after every submission. It
  // survives a reload only when the storage does, such as
  // `Plan.localStorage()` in a browser.
  const pending = await Write.listProgress(ens, { account: ens.account, status: "pending" })

  const resumed = []
  for (const progress of pending) {
    // The steps already submitted are confirmed, not sent again. A plan sent
    // through a route (`via`) resumes only with the same route; without it the
    // call fails with `PlanError` (`PlanRouteRequired`).
    const result = await Write.resume(ens, progress)
    resumed.push({ id: progress.plan.id, operation: progress.plan.operation, hashes: result.hashes })
  }

  return resumed
}
```

## More examples

- **[Keeping progress across reloads](./10_storage.ts)**:
  Give the client a storage that outlives the page, so a write interrupted by
  a reload can resume. `Plan.Storage` is a Promise interface: any store fits.
- **[Recovering a send that failed part way](./20_recover.ts)**:
  A write with several steps can stop after some of them, such as when the
  user closes the wallet. The error carries the plan's id: read its progress,
  record a transaction sent outside ensforge, and resume the rest.
