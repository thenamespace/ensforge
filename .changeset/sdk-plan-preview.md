---
"@ensforge/sdk": minor
---

Add `Plan.preview`: what sending a plan would change, before anyone signs it. It simulates the plan's calls with `eth_simulateV1`, a new block after each wait, then reads each name the plan touches before and after: its owner, manager, registrant, resolver, subregistry, expiry, status, fuses, ENSv2 registry roles and the records its calls change, and the primary names of the addresses it touches. `changes` lists only the values that differ, as `Plan.Change`. Off-chain record writes (ERC-7884) are listed in `offchain`, not simulated. An RPC without `eth_simulateV1` fails with the new `ChainError` reason `SimulationUnsupported`.
