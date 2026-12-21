# Agent registrations

An agent registration is the text record `agent-registration[<registry>][<agentId>]` on a name, its registry an
ERC-7930 interoperable address. Any value that is not empty attests the agent.

- `AgentRegistration.verify` checks one agent on a name through the Universal Resolver.
- `AgentRegistration.get` lists a name's registrations. It needs an indexer to know the record keys.
- `AgentRegistration.add` writes the record (`"1"` by default) and `AgentRegistration.remove` deletes it. Each is a
  `Records.set` write with its checks.
- `AgentRegistration.toKey` and `AgentRegistration.fromKey` convert between agents and record keys.
- An attestation stays when the name changes owner. ENSIP-25 asks clients to weigh ownership changes themselves.

## Verifying an agent's name

Check that a name attests an AI agent from an agent registry such as
ERC-8004's (ENSIP-25), before showing the name for the agent.

```ts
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
```

## More examples

- **[Attesting that a name belongs to an agent](./20_attest-an-agent.ts)**:
  Set the ENSIP-25 text record that links a name to an agent registry entry.
  It is a `Records.set` write with one text record, with its checks.
