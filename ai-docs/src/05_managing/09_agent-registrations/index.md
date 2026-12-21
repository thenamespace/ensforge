---
title: "Agent registrations"
description: "ENSIP-25 text records that attest a name belongs to an AI agent in a registry such as ERC-8004's."
---

An agent registration is the text record `agent-registration[<registry>][<agentId>]` on a name, its registry an
ERC-7930 interoperable address. Any value that is not empty attests the agent.

- `AgentRegistration.verify` checks one agent on a name through the Universal Resolver.
- `AgentRegistration.get` lists a name's registrations. It needs an indexer to know the record keys.
- `AgentRegistration.add` writes the record (`"1"` by default) and `AgentRegistration.remove` deletes it. Each is a
  `Records.set` write with its checks.
- `AgentRegistration.toKey` and `AgentRegistration.fromKey` convert between agents and record keys.
- An attestation stays when the name changes owner. ENSIP-25 asks clients to weigh ownership changes themselves.
