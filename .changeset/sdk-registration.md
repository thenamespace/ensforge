---
"@ensforge/sdk": minor
---

Add the `Registration` module: `.eth` registration and renewal on ENSv2, in both APIs.

- Reads: `isAvailable`, `getPrice`, `getRenewalPrice`, `getParameters` and `getCommitmentStatus`. `getPrice` takes `at` to price a premium at a later time.
- Writes: `commit`, `register` and `renew`, sent with `Write.send`. `register` commits, waits for the commitment's minimum age on the chain's clock, then registers. It returns the secret, the commitments, each name's token id and expiry, and the amount paid.
- Payment is in USDC or DAI, or any token the price oracle accepts. A new approval adds 2% headroom to `register`, so a small price change does not fail the reveal. An allowance that covers the price is left as it is.
- `register` gives each name a resolver: the signer's shared resolver for its own names, a new one for someone else's. It can set records and the primary name in the same plan.
- `renew` renews ENSv2 names through the ETHRegistrar and names still on ENSv1 through ETHRenewerV1. `until` renews each name up to one expiry.
- `days`, `years` and `makeCommitment` (with `makeCommitmentUnsafe`) are pure helpers.
- Plans warn with `NAME_NORMALIZED`, `COMMITMENT_RECOMMITTED` and `NAME_ALREADY_RENEWED`. `RegistrationError`'s `CommitmentExists` now carries `readyAt`.
- A revert with `ERC1155InvalidReceiver` fails as `InputError` (`InvalidAddress`).

1.2's `registration.commitSync`, `registerSync` and `renewSync` become `Registration.commit`, `register` and `renew` sent with `Write.send`, which waits for the receipts.
