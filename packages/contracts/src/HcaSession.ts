/**
 * The EIP-712 session approval an HCA owner signs so a session key can act for the HCA through Rhinestone's
 * intents. The HCA's `HCAOwnerAndSessionValidator` recomputes this message, so every field here is fixed by the
 * contract: the default Smart Session permissions, a one-of-one Ownable validator and the session terms in the salt.
 *
 * **Details**
 *
 * The signing domain depends on the deployment: read it from `Deployments.Capabilities.hcaSessionDomain`. Mainnet
 * (contracts-v2 v1.0.1 validator) uses Rhinestone's `SmartSessionEmissary` domain, Sepolia (v2.0.2) its own
 * `ENS HCA Authorization` domain. Neither has a chain ID, so one signature approves sessions on several chains.
 *
 * **Example** (Approving a session on Sepolia)
 *
 * ```ts import.meta.vitest
 * import { Deployments, HcaSession } from "@ensforge/contracts"
 *
 * const salt = HcaSession.salt({
 *   sessionNonce: BigInt(0),
 *   validUntil: BigInt(1_800_000_000),
 *   resolver: "0x04B48A429040bD220157E7A4b1CB46579A1F4750",
 *   refundToken: Deployments.sepolia.v2.paymentTokens.usdc,
 *   maxRefundExchangeRate: BigInt(20_000_000_000),
 *   maxRefundGasOverhead: BigInt(500_000),
 *   maxRefundAmount: BigInt(100_000_000)
 * })
 * const session = HcaSession.signedSession({
 *   account: "0x7694Dd1EE285ac26BbB8610D69b0187810197ad8",
 *   sessionKey: "0x0000000000000000000000000000000000000001",
 *   salt
 * })
 *
 * const typedData = HcaSession.typedData({
 *   domain: Deployments.sepolia.v2.capabilities.hcaSessionDomain,
 *   sessions: [{ chainId: 11155111, session }]
 * })
 *
 * typedData.domain.name // => "ENS HCA Authorization"
 * ```
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/src/hca/libraries/HCASmartSessionLib.sol
 * @stability unstable
 * @since 1.3.0
 */
import {
  type Address,
  encodeAbiParameters,
  hashStruct,
  hashTypedData,
  type Hex,
  keccak256,
  maxUint256,
  type TypedDataDefinition
} from "viem"

import type { Capabilities } from "./deployments/types.ts"

/**
 * `accountId()` of the standalone single-owner HCA on mainnet and Sepolia.
 *
 * @stability unstable
 * @category constants
 * @since 1.3.0
 */
export const accountId = "ens-standalone-hca.1.1.0"

/**
 * Rhinestone's SmartSessionEmissary. A session approval names it inside the signed session. The HCA never calls it.
 *
 * @stability unstable
 * @category constants
 * @since 1.3.0
 */
export const smartSessionEmissary: Address = "0xad568B3F825A8d5FFc06DD3253526B64D810Ae89"

/**
 * Rhinestone's one-of-one Ownable session validator, which holds the session key in a session approval.
 *
 * @stability unstable
 * @category constants
 * @since 1.3.0
 */
export const ownableSessionValidator: Address = "0x000000000013fdB5234E4E3162a810F54d9f7E98"

/**
 * The EIP-712 domain of each session domain a deployment can use, keyed like
 * `Deployments.Capabilities.hcaSessionDomain`.
 *
 * @stability unstable
 * @category constants
 * @since 1.3.0
 */
export const domains = {
  "smart-session": { name: "SmartSessionEmissary", version: "1" },
  hca: { name: "ENS HCA Authorization", version: "1" }
} as const satisfies Record<Capabilities["hcaSessionDomain"], { readonly name: string; readonly version: string }>

/**
 * The EIP-712 types of a session approval: Rhinestone's multi-chain Smart Session.
 *
 * @stability unstable
 * @category constants
 * @since 1.3.0
 */
export const types = {
  PolicyData: [
    { name: "policy", type: "address" },
    { name: "initData", type: "bytes" }
  ],
  ActionData: [
    { name: "actionTargetSelector", type: "bytes4" },
    { name: "actionTarget", type: "address" },
    { name: "actionPolicies", type: "PolicyData[]" }
  ],
  ERC7739Context: [
    { name: "appDomainSeparator", type: "bytes32" },
    { name: "contentName", type: "string[]" }
  ],
  ERC7739Data: [
    { name: "allowedERC7739Content", type: "ERC7739Context[]" },
    { name: "erc1271Policies", type: "PolicyData[]" }
  ],
  LockTagData: [
    { name: "lockTag", type: "bytes12" },
    { name: "claimPolicies", type: "PolicyData[]" }
  ],
  SignedPermissions: [
    { name: "actions", type: "ActionData[]" },
    { name: "erc7739Policies", type: "ERC7739Data" },
    { name: "lockTagPolicies", type: "LockTagData" },
    { name: "permitGenericPolicy", type: "bool" }
  ],
  SignedSession: [
    { name: "account", type: "address" },
    { name: "expires", type: "uint256" },
    { name: "nonce", type: "uint256" },
    { name: "permissions", type: "SignedPermissions" },
    { name: "salt", type: "bytes32" },
    { name: "sessionValidator", type: "address" },
    { name: "sessionValidatorInitData", type: "bytes" },
    { name: "smartSessionEmissary", type: "address" }
  ],
  ChainSession: [
    { name: "chainId", type: "uint64" },
    { name: "session", type: "SignedSession" }
  ],
  MultiChainSession: [{ name: "sessionsAndChainIds", type: "ChainSession[]" }]
} as const

/**
 * The limits a session approval binds besides its key and its account. They are hashed into the session salt.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export interface Terms {
  /** The HCA's session nonce (0 before it is deployed). `revokeSessions()` increments it. */
  readonly sessionNonce: bigint
  /** Unix seconds after which the session is invalid. */
  readonly validUntil: bigint
  /** The one resolver the session may deploy or write to. */
  readonly resolver: Address
  /** The token the intent executor is refunded in. */
  readonly refundToken: Address
  /** Most refund-token base units per ETH. */
  readonly maxRefundExchangeRate: bigint
  /** Most gas the executor may add to the measured gas. */
  readonly maxRefundGasOverhead: bigint
  /** Most refund-token base units the executor may take per intent. */
  readonly maxRefundAmount: bigint
}

/**
 * The `SignedSession` message of a session approval.
 *
 * @stability unstable
 * @category models
 * @since 1.3.0
 */
export type SignedSession = TypedDataDefinition<typeof types, "SignedSession">["message"]

/**
 * The session salt: `keccak256` of the terms, packed in the validator's order.
 *
 * @see https://github.com/ensdomains/contracts-v2/blob/567be9ef11cb2820364ef9e07b11487d709e5962/contracts/src/hca/HCAOwnerAndSessionValidator.sol
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const salt = (terms: Terms): Hex =>
  keccak256(
    encodeAbiParameters(
      [
        { type: "uint96" },
        { type: "uint48" },
        { type: "address" },
        { type: "address" },
        { type: "uint96" },
        { type: "uint48" },
        { type: "uint96" }
      ],
      [
        terms.sessionNonce,
        Number(terms.validUntil),
        terms.resolver,
        terms.refundToken,
        terms.maxRefundExchangeRate,
        Number(terms.maxRefundGasOverhead),
        terms.maxRefundAmount
      ]
    )
  )

// Rhinestone's sudo policy. The validator enforces its own policy and ignores the signed permissions, but it hashes
// exactly these defaults (`DEFAULT_SIGNED_PERMISSIONS_HASH`), so the message must contain them.
const sudoPolicy = { policy: "0x0000003111cD8e92337C100F22B7A9dbf8DEE301", initData: "0x" } as const

const defaultPermissions = {
  actions: [
    {
      actionTargetSelector: "0x00000001",
      actionTarget: "0x0000000000000000000000000000000000000001",
      actionPolicies: [sudoPolicy]
    }
  ],
  erc7739Policies: {
    allowedERC7739Content: [
      { appDomainSeparator: "0x0000000000000000000000000000000000000000000000000000000000000000", contentName: [""] }
    ],
    erc1271Policies: [sudoPolicy]
  },
  lockTagPolicies: { lockTag: "0x000000000000000000000000", claimPolicies: [] },
  permitGenericPolicy: true
} as const

/**
 * The `SignedSession` of a session key: the default permissions, the key in a one-of-one Ownable validator, and the
 * terms in `salt`.
 *
 * @stability unstable
 * @category constructors
 * @since 1.3.0
 */
export const signedSession = (options: {
  readonly account: Address
  readonly sessionKey: Address
  readonly salt: Hex
}): SignedSession => ({
  account: options.account,
  expires: maxUint256,
  nonce: BigInt(0),
  permissions: defaultPermissions,
  salt: options.salt,
  sessionValidator: ownableSessionValidator,
  sessionValidatorInitData: encodeAbiParameters(
    [{ type: "uint256" }, { type: "address[]" }],
    [BigInt(1), [options.sessionKey]]
  ),
  smartSessionEmissary
})

/**
 * The Smart Session permission id of a session key, as the validator derives it.
 *
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const permissionId = (options: { readonly sessionKey: Address; readonly salt: Hex }): Hex =>
  keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "bytes" }, { type: "bytes32" }],
      [
        ownableSessionValidator,
        encodeAbiParameters([{ type: "uint256" }, { type: "address[]" }], [BigInt(1), [options.sessionKey]]),
        options.salt
      ]
    )
  )

/**
 * The struct hash of one signed session: the per-chain digest a multi-chain approval lists.
 *
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const digest = (session: SignedSession): Hex =>
  hashStruct({ types, primaryType: "SignedSession", data: session })

/**
 * The typed data an HCA owner signs to approve sessions on one or more chains, under the deployment's domain.
 *
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const typedData = <const Domain extends Capabilities["hcaSessionDomain"]>(options: {
  readonly domain: Domain
  readonly sessions: ReadonlyArray<{ readonly chainId: number; readonly session: SignedSession }>
}): TypedDataDefinition<typeof types, "MultiChainSession"> & { readonly domain: (typeof domains)[Domain] } => ({
  domain: domains[options.domain],
  types,
  primaryType: "MultiChainSession",
  message: {
    sessionsAndChainIds: options.sessions.map(({ chainId, session }) => ({ chainId: BigInt(chainId), session }))
  }
})

/**
 * The digest an HCA owner signs to approve sessions, under the deployment's domain.
 *
 * @stability unstable
 * @category encoding
 * @since 1.3.0
 */
export const approvalDigest = (options: {
  readonly domain: Capabilities["hcaSessionDomain"]
  readonly sessions: ReadonlyArray<{ readonly chainId: number; readonly session: SignedSession }>
}): Hex => hashTypedData(typedData(options))
