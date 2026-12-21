import { inject } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import { IndexerBigname, Plan } from "@ensforge/sdk"
import { Ensforge, Registration, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, http, parseAbi } from "viem"
import { baseSepolia, sepolia } from "viem/chains"

import { accountOf, type Area } from "./accounts.test-utils.ts"

/**
 * The RPC URL a variable of `.env.local` names. The lane's global setup fails first when a required one is missing.
 *
 * @internal
 */
export const rpcUrl = (variable: string): string => process.env[variable] ?? ""

/**
 * The Sepolia and Base Sepolia transports every live client uses. Public RPCs are off, so a read never leaves them.
 *
 * @internal
 */
export const transports = () => ({
  [sepolia.id]: http(rpcUrl("ENSFORGE_SEPOLIA_RPC_URL")),
  [baseSepolia.id]: http(rpcUrl("ENSFORGE_BASE_SEPOLIA_RPC_URL"))
})

/**
 * An ensforge client on Sepolia signing as an area's account, reading the public bigname, with a plan storage of its
 * own.
 *
 * @internal
 */
export const liveClient = (
  area: Area,
  options?: { readonly role?: "signer" | "second" | undefined; readonly storage?: Plan.Storage | undefined }
) =>
  Ensforge.layer({
    chain: sepolia,
    transports: transports(),
    account: accountOf(area, options?.role ?? "signer"),
    indexer: IndexerBigname.make(),
    storage: options?.storage ?? Plan.memoryStorage(),
    publicRpc: false
  })

/**
 * A label unique to this run and area: `efl<run><area><suffix>`. Fresh labels mean nothing a run leaves behind ever
 * breaks the next one.
 *
 * @internal
 */
export const label = (area: Area, suffix: string): string =>
  `efl${inject("ensforgeLiveRun")}${area.toLowerCase().slice(0, 4)}${suffix}`

/**
 * The shortest registration ENSv2's registrar on Sepolia takes: 28 days (`MIN_REGISTER_DURATION`).
 *
 * @internal
 */
export const minDuration: bigint = Registration.days(28)

/**
 * ENS's mock stablecoins on Sepolia, which ENSv2's registrar takes as payment. Anyone may mint them.
 *
 * @internal
 */
export const paymentTokens = Deployments.sepolia.v2.paymentTokens

/**
 * The most a mock stablecoin mints in one call (`MintLimitExceeded` above): 10,000 tokens, 6 decimals for USDC and 18
 * for DAI. Far more than any registration the lane makes.
 *
 * @internal
 */
export const mintLimit = { usdc: 10_000n * 10n ** 6n, dai: 10_000n * 10n ** 18n } as const

/**
 * Mints `amount` of a mock stablecoin to `to`, as a plain ensforge write.
 *
 * @internal
 */
export const mint = (token: keyof typeof paymentTokens, to: Address, amount: bigint = mintLimit[token]) =>
  Write.send(Write.fromCalls({
    operation: "Live.mint",
    calls: [{
      to: paymentTokens[token],
      data: encodeFunctionData({
        abi: parseAbi(["function mint(address to, uint256 amount)"]),
        functionName: "mint",
        args: [to, amount]
      })
    }]
  }))

/**
 * Registers ENSv2 `.eth` names for the client's signer for the shortest duration, paying with freshly minted mock
 * USDC unless the options say otherwise.
 *
 * @internal
 */
export const register = Effect.fnUntraced(function*(
  area: Area,
  options: Omit<Registration.RegisterOptions, "duration" | "paymentToken"> & {
    readonly paymentToken?: keyof typeof paymentTokens | undefined
  }
) {
  yield* mint(options.paymentToken ?? "usdc", accountOf(area).address)

  return yield* Write.send(Registration.register({ duration: minDuration, ...options }))
})
