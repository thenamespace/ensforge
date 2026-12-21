---
"@ensforge/sdk": minor
---

Add `AgentRegistration` for ENSIP-25 agent registrations. `toKey` and `fromKey` build and read the `agent-registration[<registry>][<agentId>]` text key. `verify` checks one registration on chain. `get` lists a name's registrations, with keys from the indexer and values from the chain. `add` and `remove` write the record through `Records.set`.
