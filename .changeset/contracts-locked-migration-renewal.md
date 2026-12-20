---
"@ensforge/contracts": minor
---

Remove the `lockedMigrationRenewal` capability. Mainnet and Sepolia both run the contracts-v2 v2.0.2 locked migration controller, which gives a name that may extend its expiry `uint64.max` instead of a renew role.
