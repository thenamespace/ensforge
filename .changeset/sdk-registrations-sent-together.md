---
"@ensforge/sdk": patch
---

Fix registrations and renewals sent together in one `Write.send`. Each returned the names and total price of all of them, and now returns its own. Renewing a name to the same `until` twice renews and charges once, with the `NAME_ALREADY_RENEWED` warning or `NameAlreadyRenewed` for the second. Two registrations, or two migrations with `resolver: "owned"`, deploy the account's shared resolver once instead of failing. Payments count what the writes before them spend, so an existing allowance that covers only one of them no longer makes the send fail, and a balance too small for all of them fails with `InsufficientTokenBalance`.
