/**
 * @title Pricing a renewal
 *
 * Price renewing names before asking for payment. Each item says which
 * contract renews the name and when it expires now.
 */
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
