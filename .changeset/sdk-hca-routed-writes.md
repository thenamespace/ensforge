---
"@ensforge/sdk": minor
---

Migrations and primary names sent through the signer's own HCA use the contracts built for HCAs.

- A migration through `Hca.route()` moves the names with the MigrationHelper, so the HCA never holds the tokens. The owner approves the MigrationHelper in the `hca-setup` step and revokes the approval in the last step. A NameWrapper approval the HCA held before is not revoked.
- A routed migration that copies records delegates the resolver to the HCA and takes the delegation back afterwards, also when `Write.resume` finishes it.
- A primary name through `Hca.route()` is set with the reverse registrar adapters' HCA entry points (`setNameWithHCA`, `claimWithHCA`), so the reverse record names the owner, not the HCA. An adapter that rejects the HCA's owner fails with `AuthorizationError` `NotApproved`.
- The NameWrapper's `ERC1155: caller is not owner nor approved` revert fails with `AuthorizationError` `NotApproved`. It was `ChainError` `ContractReverted`.
