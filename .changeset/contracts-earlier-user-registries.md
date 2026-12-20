---
"@ensforge/contracts": minor
---

`V2.earlierImplementations.userRegistry` lists the UserRegistry implementations ENS deployed before the latest one: six on mainnet and eight on Sepolia. Each entry says whether its `canUpgradeFrom` accepts any previous implementation (`acceptsAnyUpgrade`). A registry on such a build can run other code and upgrade back. `Deployments.issues` checks the list.
