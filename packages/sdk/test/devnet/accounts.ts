import { keccak256, toHex } from "viem"
import { mnemonicToAccount, type PrivateKeyAccount, privateKeyToAccount } from "viem/accounts"

// anvil's public test mnemonic: devnet's dev accounts are its first ten keys, each funded on every chain. Setup sends
// take private-key accounts, so each key is taken out of the HD wallet.
const account = (addressIndex: number): PrivateKeyAccount =>
  privateKeyToAccount(
    toHex(
      mnemonicToAccount("test test test test test test test test test test test junk", { addressIndex }).getHdKey()
        .privateKey!
    )
  )

/**
 * The named dev accounts of the ENS devnets. Index 0 stays devnet's default signer; each setup module deploys from
 * a key of its own, then hands its contracts to these.
 *
 * @internal
 */
export const accounts = {
  /** Stands in for the ENS DAO: owns the root, the registrars and every admin role. */
  owner: account(1),
  user: account(2),
  user2: account(3),
  /** Owns the root names fixtures register under. */
  nameOwner: account(4),
  alice: account(5),
  bob: account(6),
  carol: account(7),
  operator: account(8),
  approved: account(9)
}

/**
 * The key the devnet's CCIP-Read gateways sign answers with, which the L2 families' resolvers trust. It holds no
 * ether.
 *
 * @internal
 */
export const gatewaySigner = account(10)

/**
 * The key devnet deploys setup module `module`'s contracts from: devnet derives it from the module's name. A module
 * that takes over another's contracts signs with it.
 *
 * @internal
 */
export const moduleDeployer = (module: string): PrivateKeyAccount =>
  privateKeyToAccount(keccak256(toHex(`devnet/deployer/${module}`)))
