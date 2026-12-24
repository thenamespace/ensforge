# Renewing names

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

## Pricing a renewal

Price renewing names before asking for payment. Each item says which
contract renews the name and when it expires now.

```ts
import { type Ensforge, Registration } from "@ensforge/sdk"
import { formatUnits } from "viem"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const price = await Registration.getRenewalPrice(ens, {
    names: [name],
    // Adds a year to each name's expiry. `until` renews every name up to one
    // date instead.
    duration: Registration.years(1)
  })

  return {
    total: `${formatUnits(price.total, price.token.decimals)} ${price.token.symbol}`,
    items: price.items.map((item) => ({
      name: item.name,
      // `"v2-registrar"` for a name on ENSv2, `"v1-renewer"` for a name still
      // on ENSv1. The renewal is the same write either way.
      route: item.route,
      expiresAt: new Date(Number(item.expiry) * 1000).toISOString()
    }))
  }
}
```

## More examples

- **[Renewing names to one date](./20_renew-names.ts)**:
  Renew several names so they all expire on the same day. Anyone may renew a
  name: the signer pays, and the owners stay the same.
