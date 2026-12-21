/**
 * @title Committing now and registering later
 *
 * Send the commitment on its own, keep its secret, and register later with
 * the same options and that secret, possibly in another session. Use it when
 * the app cannot keep a plan running through the commitment's wait.
 */
import { type Ensforge, Registration, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // The commitment covers every option, the resolver included. Reveal with
  // the same options and the same signer, or the registrar finds no
  // commitment.
  const options = { names: name, duration: Registration.years(1) }

  const committed = await Write.send(ens, Registration.commit(options))

  // Store `secret` and `readyAt` where the next session finds them: the name
  // can be registered from block timestamp `readyAt`.
  const { secret, readyAt } = committed.value

  // Later: the same options with the secret. A commitment that is not ready
  // yet is waited for, and an expired one is made again.
  const registered = await Write.send(ens, Registration.register({ ...options, secret }))

  return { readyAt, names: registered.value.names }
}
