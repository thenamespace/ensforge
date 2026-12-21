# Availability and prices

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

## Checking availability and price

Check that a `.eth` name can be registered and what a year costs, before
asking the user to register it. Prices are in the payment token's smallest
unit: format them with its `decimals`.

```ts
import { type Ensforge, Registration } from "@ensforge/sdk"
import { formatUnits } from "viem"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // Both reads go out together. Concurrent reads on one chain share a
  // multicall.
  const [available, price] = await Promise.all([
    // `false` for a registered name, a name in its grace period, a name still
    // reserved for its ENSv1 owner, and a label the registrar does not sell.
    Registration.isAvailable(ens, { name }),
    // `Registration.years` turns years of 365 days into seconds. The price is
    // in USDC unless `paymentToken` says otherwise.
    Registration.getPrice(ens, { name, duration: Registration.years(1) })
  ])

  return {
    available,
    // A recently released name costs its rent plus a premium that decays over
    // time. A name that is not released is priced at its rent alone.
    rent: formatUnits(price.base, price.token.decimals),
    premium: formatUnits(price.premium, price.token.decimals),
    total: `${formatUnits(price.total, price.token.decimals)} ${price.token.symbol}`
  }
}
```

## More examples

- **[Pricing in each payment token](./10_payment-tokens.ts)**:
  List the ERC-20 tokens the registrar accepts and price a name in each, so
  the user can choose how to pay. The registrar takes no ETH.
