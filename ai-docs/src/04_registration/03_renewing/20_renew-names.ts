/**
 * @title Renewing names to one date
 *
 * Renew several names so they all expire on the same day. Anyone may renew a
 * name: the signer pays, and the owners stay the same.
 */
import { type Ensforge, Name, Registration, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const names = [name]

  // Align on a year after the name that expires last. Expiries are block
  // timestamps: count from them, not from the device's clock, which can
  // differ from chain time.
  const states = await Promise.all(names.map((name) => Name.get(ens, { name })))
  const latest = states.reduce((max, state) => (state.expiry !== null && state.expiry > max ? state.expiry : max), 0n)
  const until = latest + Registration.years(1)

  // With `until`, a name that already expires after that date is left out of
  // the plan. Sending the same renewal again never pays twice.
  const { value } = await Write.send(ens, Registration.renew({ names, until }))

  return { names: value.names, paid: value.paid }
}
