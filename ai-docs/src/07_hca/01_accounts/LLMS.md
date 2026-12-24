# HCA accounts

The `Hca` module reads an owner's HCA and sends writes as it.

- `Hca.predictAddress(ens, { owner })` computes the HCA's address without a request. It is the same before and after
  deployment.
- `Hca.get` reads the account: `deployed`, `implementation`, `sessionNonce`, and the failed checks in `problems`.
  `Hca.verify` rejects with `HcaError` (`HcaNotVerified`) when a check fails.
- `Hca.deploy()` deploys the signer's HCA. Routes deploy an undeployed HCA themselves.
- `Write.send(ens, write, { via: Hca.route() })` sends any write's calls as the signer's HCA. A route is never applied
  implicitly. The plan's account becomes the HCA. The call's `account` signs, else the client's.
- The HCA's own ETH and tokens are spent first. The owner adds what it lacks, unless `funding: "none"`.
- `Hca.execute({ calls })` makes plain calls from the HCA, in order and atomically.
- `Hca.getUpgrade` says whether the HCA may upgrade to an implementation, and `Hca.upgrade` upgrades it.
  `HcaGovernance` reads and changes which implementations the factory deploys and the upgrade set approves.

## Reading and verifying an owner's HCA

Every owner has one HCA address, deployed or not. Predict it without a
request, read what its checks find, and verify it before trusting it.

```ts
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
```

## More examples

- **[Routing a write through the HCA](./10_routing.ts)**:
  Pass `via: Hca.route()` to send a write's calls as the signer's HCA. The
  route rewrites the plan: the HCA becomes its account, and the calls run in
  `executeByOwner` executions.
- **[Checking an HCA upgrade and its governance](./20_upgrades.ts)**:
  An HCA upgrades only to an implementation the upgrade set approves. Read who
  governs the HCA contracts, and whether an upgrade is allowed, before asking
  the owner to sign one.
