import { concat, type Hex, keccak256, parseEther, stringToHex } from "viem"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

/**
 * What the live lane funds an area's accounts up to before a run, per chain. An area can never spend more than this
 * in a run: its accounts hold nothing else. `second` is the area's other account, for transfers, roles and claims.
 *
 * @internal
 */
export interface Budget {
  readonly sepolia?: bigint | undefined
  readonly base?: bigint | undefined
  readonly second?: bigint | undefined
  readonly secondBase?: bigint | undefined
}

const small = parseEther("0.005")
const large = parseEther("0.02")
const l2 = parseEther("0.001")

/**
 * One entry per live test file. Each file signs with its own accounts, so files run in parallel without sharing a
 * nonce.
 *
 * @internal
 */
export const budgets = {
  client: {},
  registration: { sepolia: large },
  name: { sepolia: large, second: small },
  records: { sepolia: large },
  resolver: { sepolia: large },
  primaryName: { sepolia: large, base: l2, second: small },
  subname: { sepolia: large },
  registry: { sepolia: large },
  access: { sepolia: large, second: small },
  v1: {},
  dns: {},
  write: { sepolia: large },
  hca: { sepolia: large },
  hcaSession: { sepolia: large },
  agentRegistration: { sepolia: large },
  event: { sepolia: large },
  indexer: { sepolia: large },
  base: { sepolia: small, base: parseEther("0.005") },
  mainnet: {}
} as const satisfies Record<string, Budget>

/** @internal */
export type Area = keyof typeof budgets

/**
 * The burner the lane funds every area from: `ENSFORGE_SEPOLIA_PRIVATE_KEY`.
 *
 * @internal
 */
export const burnerKey = (): Hex => {
  const key = process.env["ENSFORGE_SEPOLIA_PRIVATE_KEY"]
  if (key === undefined || key === "") throw new Error("ENSFORGE_SEPOLIA_PRIVATE_KEY is not set")

  return (key.startsWith("0x") ? key : `0x${key}`) as Hex
}

/**
 * An area's account, derived from the burner's key: the same address every run, so its leftover funds carry over and
 * the next run only tops it up.
 *
 * @internal
 */
export const accountOf = (area: Area, role: "signer" | "second" = "signer"): PrivateKeyAccount =>
  privateKeyToAccount(keccak256(concat([burnerKey(), stringToHex(`ensforge-live/${area}/${role}`)])))
