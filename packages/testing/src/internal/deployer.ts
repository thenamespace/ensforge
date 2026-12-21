import { keccak256, toHex } from "viem"
import { type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

/**
 * The key devnet deploys setup module `module`'s contracts from: devnet derives it from the module's name. A module
 * that takes over another's contracts signs with it.
 */
export const moduleDeployer = (module: string): PrivateKeyAccount =>
  privateKeyToAccount(keccak256(toHex(`devnet/deployer/${module}`)))
