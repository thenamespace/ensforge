/**
 * @title Pricing in each payment token
 *
 * List the ERC-20 tokens the registrar accepts and price a name in each, so
 * the user can choose how to pay. The registrar takes no ETH.
 */
import { type Ensforge, Registration } from "@ensforge/sdk"
import { formatUnits } from "viem"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  // The registrar's parameters, in seconds, with the tokens of the deployment
  // that its price oracle accepts now.
  const parameters = await Registration.getParameters(ens)

  const prices = await Promise.all(
    parameters.paymentTokens.map(async (token) => {
      // A token is given by address, or as `"usdc"` or `"dai"`.
      const price = await Registration.getPrice(ens, {
        name,
        duration: Registration.years(1),
        paymentToken: token.address
      })

      return { symbol: token.symbol, total: formatUnits(price.total, price.token.decimals) }
    })
  )

  return {
    prices,
    // The shortest registration the registrar takes, and how long a commitment
    // must wait before the name can be registered.
    minDurationDays: Number(parameters.minDuration / Registration.days(1)),
    minCommitmentAgeSeconds: parameters.minCommitmentAge
  }
}
