/**
 * @title Checking availability and price
 *
 * Check that a `.eth` name can be registered and what a year costs, before
 * asking the user to register it. Prices are in the payment token's smallest
 * unit: format them with its `decimals`.
 */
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
