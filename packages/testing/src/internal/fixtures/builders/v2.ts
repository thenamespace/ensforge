import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as VerifiableProxy from "@ensforge/contracts/VerifiableProxy"
import { mockErc20Abi } from "devnet/modules/tokens"
import * as Effect from "effect/Effect"
import {
  type Address,
  encodeFunctionData,
  type Hex,
  keccak256,
  maxUint256,
  namehash,
  stringToHex,
  zeroAddress,
  zeroHash
} from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import type * as Context from "../Context.ts"
import { secretFor } from "./names.ts"

// VerifiableFactory proxies are CREATE2, so the address is known before the deploy.
const deployProxy = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly implementation: Address
  readonly salt: bigint
  readonly data: Hex
  readonly deployer: PrivateKeyAccount
}) {
  const v2 = yield* c.v2
  const proxyLogic = yield* c.read(v2.verifiableFactory, "proxyLogic", [])

  yield* c.call(v2.verifiableFactory, "deployProxy", [options.implementation, options.salt, options.data], {
    account: options.deployer
  })

  return VerifiableProxy.predictAddress({
    factory: { address: v2.verifiableFactory.address, proxyLogic },
    deployer: options.deployer.address,
    salt: options.salt
  })
})

/**
 * Registers `label.eth` on ENSv2 through the ETHRegistrar after a real commitment, paid in the devnet's USDC, which
 * is minted to the owner first. Returns the token ID and expiry as the registry reports them.
 */
export const registerV2 = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly label: string
  readonly owner: PrivateKeyAccount
  readonly duration: bigint
  readonly resolver?: Address | undefined
  readonly subregistry?: Address | undefined
}) {
  const v2 = yield* c.v2
  const { label, owner, duration } = options
  const name = `${label}.eth`
  const secret = secretFor(name)
  const resolver = options.resolver ?? zeroAddress
  const subregistry = options.subregistry ?? zeroAddress
  const usdc = { address: v2.paymentTokens.usdc, abi: mockErc20Abi }
  const account = { account: owner }

  yield* c.call(usdc, "mint", [owner.address, BigInt("10") ** BigInt("15")])
  yield* c.call(usdc, "approve", [v2.ethRegistrar.address, maxUint256], account)

  const commitment = yield* c.read(v2.ethRegistrar, "makeCommitment", [
    label,
    owner.address,
    secret,
    subregistry,
    resolver,
    duration,
    zeroHash
  ])
  yield* c.call(v2.ethRegistrar, "commit", [commitment], account)
  yield* c.clock.advance("61 seconds")
  yield* c.call(
    v2.ethRegistrar,
    "register",
    [label, owner.address, secret, subregistry, resolver, duration, usdc.address, zeroHash],
    account
  )

  const tokenId = yield* c.read(v2.ethRegistry, "findTokenId", [label])
  const expiry = yield* c.read(v2.ethRegistry, "findExpiry", [label])

  return { name, node: namehash(name), tokenId, expiry, resolver }
})

/**
 * The admin's PermissionedResolver at ensforge's canonical salt (`ownedResolverSalt`), the admin holding every role.
 * `calls` are setters, encoded against `Abis.v2.permissionedResolver`, run at initialization.
 */
export const ownedResolver = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly admin: PrivateKeyAccount
  readonly calls?: ReadonlyArray<Hex> | undefined
}) {
  const v2 = yield* c.v2

  return yield* deployProxy(c, {
    implementation: v2.permissionedResolverImplementation.address,
    salt: VerifiableProxy.ownedResolverSalt(options.admin.address),
    data: encodeFunctionData({
      abi: Abis.v2.permissionedResolver,
      functionName: "initialize",
      args: [
        [{ account: options.admin.address, roleBitmap: Roles.enhancedAccessControl.allRoles }],
        [...(options.calls ?? [])]
      ]
    }),
    deployer: options.admin
  })
})

/**
 * Deploys a UserRegistry proxy with `owner` holding every role on it, mounts it under the ENSv2 name `parent`, which
 * `owner` holds in `parentRegistry`, and names it canonically. Returns the registry's address.
 */
export const mountUserRegistry = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly parent: string
  readonly parentRegistry: Address
  readonly parentTokenId: bigint
  readonly owner: PrivateKeyAccount
  /** Tells several registries of one parent apart; the parent name by default. */
  readonly salt?: string | undefined
  /** The UserRegistry implementation; the current one by default. */
  readonly implementation?: Address | undefined
}) {
  const v2 = yield* c.v2
  const account = { account: options.owner }

  const registry = yield* deployProxy(c, {
    implementation: options.implementation ?? v2.userRegistryImplementation.address,
    salt: BigInt(keccak256(stringToHex(`registry:${options.salt ?? options.parent}`))),
    data: encodeFunctionData({
      abi: Abis.v2.userRegistry,
      functionName: "initialize",
      args: [[{ account: options.owner.address, roleBitmap: Roles.enhancedAccessControl.allRoles }]]
    }),
    deployer: options.owner
  })
  yield* c.call(
    { address: options.parentRegistry, abi: Abis.v2.permissionedRegistry },
    "setSubregistry",
    [options.parentTokenId, registry],
    account
  )
  yield* c.call(
    { address: registry, abi: Abis.v2.userRegistry },
    "setParent",
    [options.parentRegistry, options.parent.split(".")[0]!],
    account
  )

  return registry
})

/**
 * Registers `label` in an ENSv2 registry the admin controls, with explicit roles and expiry.
 */
export const v2Subname = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly registry: Address
  readonly parent: string
  readonly label: string
  readonly admin: PrivateKeyAccount
  readonly owner: Address
  readonly roles: bigint
  readonly expiry: bigint
  readonly resolver?: Address | undefined
  readonly subregistry?: Address | undefined
}) {
  const registry = { address: options.registry, abi: Abis.v2.userRegistry }
  const name = `${options.label}.${options.parent}`

  yield* c.call(
    registry,
    "register",
    [
      options.label,
      options.owner,
      options.subregistry ?? zeroAddress,
      options.resolver ?? zeroAddress,
      options.roles,
      options.expiry
    ],
    { account: options.admin }
  )
  const tokenId = yield* c.read(registry, "findTokenId", [options.label])

  return { name, node: namehash(name), tokenId }
})
