/**
 * @title Verifying an agent's name
 *
 * Check that a name attests an AI agent from an agent registry such as
 * ERC-8004's (ENSIP-25), before showing the name for the agent.
 */
import { AgentRegistration, type Ensforge } from "@ensforge/sdk"

// The agent as the registry entry gives it: the registry's chain and address,
// and the agent's id there.
const agent = {
  registry: { chainId: 1, address: "0x8004A169FB4a3325136EB29fA0ceB6D2e539a432" },
  agentId: 167n
}

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Reads the agent's text record through the Universal Resolver. Any value
  // that is not empty attests the agent.
  const verified = await AgentRegistration.verify(ens, { name, ...agent })

  return {
    verified,
    // The record key, for `Records.getText` or an indexer query.
    key: AgentRegistration.toKeyUnsafe(agent)
  }
}
