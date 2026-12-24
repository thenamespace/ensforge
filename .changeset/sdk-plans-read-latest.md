---
"@ensforge/sdk": patch
---

Plans and previews read the latest block, whatever the client's `blockTag`. `Plan.preview` shows the records an ENSv2
resolver clears. `Write.simulate` leaves out the steps it cannot check on an RPC without `eth_simulateV1`, instead of
reporting them as failing. `Plan.localStorage` lists its other plans when one entry cannot be read. A tuple's planners
and routes get the account the send is made with.
