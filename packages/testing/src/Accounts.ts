/**
 * The named dev accounts of the ENS devnets. The ENS contracts and the fixtures are set up with these keys, so a test
 * signs as the account a fixture records as owner, manager or approved operator.
 *
 * @stability stable
 * @since 1.3.0
 */
import { toHex } from "viem"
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
 * Stands in for the ENS DAO: owns the root, the registrars and every admin role. Index 1 of anvil's test mnemonic.
 *
 * **Example** (The DAO's address)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.owner.address // => "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const owner: PrivateKeyAccount = account(1)

/**
 * A user account that holds no fixture. Index 2 of anvil's test mnemonic.
 *
 * **Example** (Sign as the user)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.user.address // => "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const user: PrivateKeyAccount = account(2)

/**
 * A second user account that holds no fixture. Index 3 of anvil's test mnemonic.
 *
 * **Example** (Sign as the second user)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.user2.address // => "0x90F79bf6EB2c4f870365E785982E1f101E93b906"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const user2: PrivateKeyAccount = account(3)

/**
 * Owns the root names fixtures register under. Index 4 of anvil's test mnemonic.
 *
 * **Example** (The parent names' owner)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.nameOwner.address // => "0x15d34AAf54267DB7D7c367839AAf71A00a2C6A65"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const nameOwner: PrivateKeyAccount = account(4)

/**
 * The account most fixtures register their names to. Index 5 of anvil's test mnemonic.
 *
 * **Example** (The usual holder)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.alice.address // => "0x9965507D1a55bcC2695C58ba16FB37d819B0A4dc"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const alice: PrivateKeyAccount = account(5)

/**
 * A second holder, for transfers and names with several roles. Index 6 of anvil's test mnemonic.
 *
 * **Example** (The second holder)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.bob.address // => "0x976EA74026E726554dB657fA54763abd0C3a0aa9"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const bob: PrivateKeyAccount = account(6)

/**
 * A third holder. Index 7 of anvil's test mnemonic.
 *
 * **Example** (The third holder)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.carol.address // => "0x14dC79964da2C08b23698B3D3cc7Ca32193d9955"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const carol: PrivateKeyAccount = account(7)

/**
 * The approved operator of the fixtures that grant an operator approval. Index 8 of anvil's test mnemonic.
 *
 * **Example** (The operator)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.operator.address // => "0x23618e81E3f5cdF7f54C3d65f7FBc0aBf5B21E8f"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const operator: PrivateKeyAccount = account(8)

/**
 * The account approved for single tokens in the fixtures that grant a token approval. Index 9 of anvil's test
 * mnemonic.
 *
 * **Example** (The approved account)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.approved.address // => "0xa0Ee7A142d267C1f36714E4a8F75612F20a79720"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const approved: PrivateKeyAccount = account(9)

/**
 * The key the devnets' CCIP-Read gateways sign answers with, which the L2 families' resolvers trust. It holds no
 * ether. Index 10 of anvil's test mnemonic.
 *
 * **Example** (The gateway signer)
 *
 * ```ts import.meta.vitest
 * import { Accounts } from "@ensforge/testing"
 *
 * Accounts.gatewaySigner.address // => "0xBcd4042DE499D14e55001CcbB24a551F3b954096"
 * ```
 *
 * @stability stable
 * @category constants
 * @since 1.3.0
 */
export const gatewaySigner: PrivateKeyAccount = account(10)
