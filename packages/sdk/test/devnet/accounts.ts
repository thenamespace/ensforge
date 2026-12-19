import { mnemonicToAccount } from "viem/accounts"

// anvil's public test mnemonic: devnet's dev accounts are its first ten keys, each funded on every chain.
const mnemonic = "test test test test test test test test test test test junk"

/**
 * The named dev accounts of the ENS devnets. Index 0 stays devnet's default signer; each setup module deploys from
 * a key of its own, then hands its contracts to these.
 *
 * @internal
 */
export const accounts = {
  /** Stands in for the ENS DAO: owns the root, the registrars and every admin role. */
  owner: mnemonicToAccount(mnemonic, { addressIndex: 1 }),
  user: mnemonicToAccount(mnemonic, { addressIndex: 2 }),
  user2: mnemonicToAccount(mnemonic, { addressIndex: 3 }),
  /** Owns the root names fixtures register under. */
  nameOwner: mnemonicToAccount(mnemonic, { addressIndex: 4 }),
  alice: mnemonicToAccount(mnemonic, { addressIndex: 5 }),
  bob: mnemonicToAccount(mnemonic, { addressIndex: 6 }),
  carol: mnemonicToAccount(mnemonic, { addressIndex: 7 }),
  operator: mnemonicToAccount(mnemonic, { addressIndex: 8 }),
  approved: mnemonicToAccount(mnemonic, { addressIndex: 9 })
}

/**
 * The key the devnet's CCIP-Read gateways sign answers with, which the L2 families' resolvers trust. It holds no
 * ether.
 *
 * @internal
 */
export const gatewaySigner = mnemonicToAccount(mnemonic, { addressIndex: 10 })
