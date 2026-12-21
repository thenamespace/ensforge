/**
 * @title Preparing on a server, signing in the browser
 *
 * A plan is plain data. Prepare it where the RPC keys live, send it as JSON,
 * and send it from the browser with the user's wallet.
 */
import { type Ensforge, Name, Plan, Records, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // On the server: plan the write for the user's address. The plan keeps that
  // account, and sending it from another account fails with `PlanError`
  // (`PlanAccountMismatch`).
  const prepared = await Write.prepare(ens, Records.set({ name, texts: { url: "https://example.com" } }), {
    account: owner
  })
  // Bigints are written as decimal strings, so the text survives any JSON
  // transport.
  const body = Plan.toJson(prepared)

  // In the browser: read the plan back. `Plan.fromJsonUnsafe` checks its shape
  // and throws `PlanError` (`PlanInvalid`) for anything else. `Plan.fromJson`
  // returns the same failure in a `Result`.
  const plan = Plan.fromJsonUnsafe(body)

  // The browser's client would now call `Write.send(ens, plan)`. Sending a
  // plan simulates it again first, and a precondition that changed since it
  // was prepared fails with `PlanError` (`PlanStale`) before the prompt.
  const simulation = await Write.simulate(ens, plan, { account: owner })

  return { id: plan.id, account: plan.account, ok: simulation.ok }
}
