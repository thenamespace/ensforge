---
"@ensforge/sdk": patch
---

Fix writes sent together under an ENSv2 name without a subregistry. `Write.send` with several `Subname.create` writes deployed one registry per subname: the last replaced the others, so earlier subnames were lost on wallets with atomic bundles, and the send failed with `PlanStale` on other wallets. They now share the registry the first one deploys, or the one an earlier `Registry.attach` or `Registry.deploy` attaches. `Plan.merge` fails with `PlanStale` for plans prepared apart that would each set the same subregistry, and `Registry.replace` fails with it after a write that changes the registry it copies.
