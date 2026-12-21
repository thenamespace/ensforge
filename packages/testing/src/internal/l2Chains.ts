/**
 * The L2 chains of the `L2` devnet, by chain ID, and the families each runs, as on mainnet.
 */
export const l2Chains = { base: 8453, optimism: 10, linea: 59144, celo: 42220 } as const

export type L2Chain = keyof typeof l2Chains
