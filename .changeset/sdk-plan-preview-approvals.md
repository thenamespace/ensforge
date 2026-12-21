---
"@ensforge/sdk": minor
---

`Plan.preview` shows the approvals a plan changes. A `tokenApproval` change gives the account approved for an ENSv1 name's NameWrapper or BaseRegistrar token, before and after, such as the approval a transfer clears. An `operator` change gives an `ApprovalForAll` operator's approval on the ENSv1 registry, the BaseRegistrar, the NameWrapper or any other contract, such as an ENSv2 registry. Operator changes name no name and come after the primary names in `changes`.

A `delegate` change gives a PublicResolver delegate's approval for a name's records (`Approval.setDelegate`), with the resolver, the owner and the delegate, before and after.
