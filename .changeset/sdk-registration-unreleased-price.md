---
"@ensforge/sdk": patch
---

Fix three `Registration` reads and helpers.

- `Registration.getPrice` prices a name that is not released yet, one that is registered, in grace or reserved for an ENSv1 name, at its rent alone. It used to add the starting premium, the highest the oracle charges.
- `Registration.isAvailable` is `false` for a label the price oracle does not sell, such as one of two characters or one over 255 bytes. The registrar's own `isAvailable` reads only the registry, so it was `true`.
- `Registration.days` and `Registration.years` take fractions, rounded to the nearest second. They used to throw a `RangeError`.
