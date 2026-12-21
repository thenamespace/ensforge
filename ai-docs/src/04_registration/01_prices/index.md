---
title: "Availability and prices"
description: "Whether a .eth name can be registered, what it costs in each payment token, and the registrar's parameters."
---

Read these before asking a user to register or renew a name. They send no transaction and need no signer.

- `Registration.isAvailable` answers `false` for a registered name, a name in its grace period, a name still reserved
  for its ENSv1 owner, and a label the registrar's price oracle does not sell, such as one of one or two characters.
- `Registration.getPrice` is the registrar's own price for `duration` seconds, in the payment token's smallest unit:
  `base` rent, the `premium` of a recently released name, and their `total`. A name that is not released is priced at
  its rent alone.
- `Registration.years(n)` and `Registration.days(n)` turn durations into seconds. A year is 365 days.
- `paymentToken` is `"usdc"` (the default), `"dai"` or the address of any token the price oracle accepts. A token it
  refuses fails with `RegistrationError` (`PaymentTokenUnsupported`); a duration below the minimum fails with
  `DurationTooShort`.
- `Registration.getParameters` reads the registrar's contracts, commitment ages, minimum duration, grace period and the
  payment tokens its oracle accepts now.
