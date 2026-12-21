/**
 * @title Reading a fixture in a test
 *
 * A test selects a seeded name state and reads it with a devnet client. In a
 * Vitest file, this body runs inside `devnetTest(Mainnet)`:
 * `test("…", async ({ l1 }) => { const fixture = await l1.fixtures.byId("records.v1"); … })`.
 */
import { type Ensforge, Name, Records } from "@ensforge/sdk"
import { Accounts } from "@ensforge/testing"

// `ens` is `DevnetClient.make(l1)`, and `name` is the fixture's name.
export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const [state, eth] = await Promise.all([Name.get(ens, { name }), Records.getAddress(ens, { name })])

  // Fixtures are seeded by the named dev accounts, so a test compares with
  // them instead of hard-coding addresses.
  if (state.owner !== Accounts.alice.address) throw new Error(`${name} should be Alice's`)
  if (eth !== Accounts.alice.address) throw new Error(`${name} should point to Alice`)

  return { kind: state.kind, owner: state.owner }
}
