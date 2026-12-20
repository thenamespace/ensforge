---
"@ensforge/sdk": minor
---

Add the `Approval` module: operators, token approvals and resolver delegates, read and written on ENSv1, ENSv2 and the Basenames and Linea L2s.

- `Approval.getOperator` and `Approval.setOperator` replace `approval.getOperator` and `approval.setOperator`. They take exactly one of `contract` (`"registry"`, `"registrar"`, `"wrapper"` or an address) and `name`. With `name` they use the contract that holds the name, on its L2 for an L2 name.
- `Approval.getToken` and `Approval.setToken` replace `approval.getToken` and `approval.setToken`. `to: null` clears the approval. A name nobody holds reads as `null`. ENSv2 names and unwrapped subnames fail with `NameError` (`UnsupportedProtocol`), and so does a Basenames subname.
- `Approval.getDelegate` and `Approval.setDelegate` replace `approval.getDelegate` and `approval.setDelegate`. A delegate approved by anyone but the owner the resolver authorizes fails before signing with `AuthorizationError` (`NotOwner`). A PermissionedResolver fails with `ResolverError` (`ResolverProfileUnsupported`).
- A token approval on a wrapped name that burned `cannotApprove` fails before signing with `AuthorizationError` (`FuseBurned`).
- The `…Sync` variants are gone: send the writes with `Write.send`.
