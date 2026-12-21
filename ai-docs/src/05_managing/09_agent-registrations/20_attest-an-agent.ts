/**
 * @title Attesting that a name belongs to an agent
 *
 * Set the ENSIP-25 text record that links a name to an agent registry entry.
 * It is a `Records.set` write with one text record, with its checks.
 */
import { AgentRegistration, type Ensforge, Write } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Writes `"1"`, as ENSIP-25 recommends. `AgentRegistration.remove` with the
  // same agent deletes the record.
  const write = AgentRegistration.add({
    name,
    registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
    agentId: 167n
  })

  const { hash } = await Write.send(ens, write)

  return hash
}
