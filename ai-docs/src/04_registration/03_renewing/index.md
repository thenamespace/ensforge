---
title: "Renewing names"
description: "Renewal prices and the write that renews names by a duration or up to one date."
---

Anyone may renew a `.eth` name: the signer pays, and the owner does not change. A name on ENSv2 renews through the
ETHRegistrar, a name still on ENSv1 through ETHRenewerV1. `Registration.renew` picks the contract per name.

- `duration` adds seconds to each name's expiry. `until` renews each name up to one block timestamp, and leaves out a
  name already there with the warning `NAME_ALREADY_RENEWED`, so a retry, or the same renewal twice in one
  `Write.send`, never pays twice. When every name is there,
  it fails with `NameError` (`NameAlreadyRenewed`).
- A name in its grace period renews from its old expiry. A renewal that would leave it expired, or expiring within a
  day, fails with `RegistrationError` (`DurationTooShort`).
- A name neither registered nor in grace fails with `NameError` (`NameNotRenewable`).
- Approvals are exact. Each call renews at most 25 names and is its own step.
- `Registration.getRenewalPrice` prices the same renewal, name by name, without `renew`'s checks.
