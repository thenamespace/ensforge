/**
 * @title Registering a name
 *
 * Register a `.eth` name with records and a primary name in one write. The
 * plan commits, waits for the commitment's minimum age, then registers. Show
 * each step's progress, since a registration takes a minute or more.
 */
import { type Ensforge, NameError, Registration, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const registration = Registration.register({
    names: name,
    duration: Registration.years(1),
    // Written on the name's resolver. A resolver ensforge deploys also gets
    // the owner's ETH address, unless `addresses` sets another one.
    records: { texts: { description: "Registered with ensforge" } },
    // Makes the name the signer's primary name once it is registered.
    primaryName: true
  })

  try {
    // The client's wallet signs. Every check runs before the first prompt:
    // availability, the duration, the resolver and the payment token balance.
    const { value } = await Write.send(ens, registration, {
      onStep: (event) => console.log(event.step.description, event.status)
    })

    // The token ids, expiries and the amount paid come from the receipts.
    return { names: value.names, paid: value.paid }
  } catch (error) {
    if (NameError.isNameError(error) && error.reason._tag === "NameNotAvailable") {
      return { names: [], paid: 0n }
    }
    throw error
  }
}
