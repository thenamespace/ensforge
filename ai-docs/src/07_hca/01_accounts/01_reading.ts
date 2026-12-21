/**
 * @title Reading and verifying an owner's HCA
 *
 * Every owner has one HCA address, deployed or not. Predict it without a
 * request, read what its checks find, and verify it before trusting it.
 */
import { type Ensforge, Hca, HcaError, Name } from "@ensforge/sdk"

export const program = async (ens: Ensforge.Ensforge, name: string) => {
  const { owner } = await Name.get(ens, { name })
  if (owner === null) throw new Error(`${name} has no owner`)

  // The CREATE2 address of the owner's HCA, computed locally. It is the same
  // before and after the HCA is deployed, so an app can show it at once.
  const address = await Hca.predictAddress(ens, { owner })

  // Reads the account: whether it is deployed, its implementation, its
  // session nonce, and the checks that failed in `problems`. Without `owner`
  // or `address`, it reads the client's signer's HCA.
  const account = await Hca.get(ens, { owner })

  try {
    // The same read, but an account with a problem rejects with `HcaError`
    // (`HcaNotVerified`). Use it before routing a write through the account.
    await Hca.verify(ens, { owner })
  } catch (error) {
    if (!HcaError.isHcaError(error)) throw error

    return { address, verified: false, problems: account.problems }
  }

  return {
    address,
    verified: true,
    deployed: account.deployed,
    // The implementation the HCA's VerifiableFactory vouches for, never what
    // the account reports about itself.
    implementation: account.implementation,
    sessionNonce: account.sessionNonce
  }
}
