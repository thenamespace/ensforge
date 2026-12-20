import * as Predicate from "effect/Predicate"
import { type Address, type Hex, hexToBytes, isAddress, isAddressEqual, isHex } from "viem"

import * as AuthorizationError from "../../AuthorizationError.ts"
import * as ChainError from "../../ChainError.ts"
import * as ConfigError from "../../ConfigError.ts"
import * as DnsError from "../../DnsError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as GatewayError from "../../GatewayError.ts"
import * as HcaError from "../../HcaError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import * as RegistrationError from "../../RegistrationError.ts"
import * as ResolverError from "../../ResolverError.ts"
import * as WalletError from "../../WalletError.ts"
import { namesOf } from "../role/table.ts"

/**
 * The kind of contract a call went to: registry and resolver roles share bit positions, so naming missing roles
 * needs it.
 *
 * @internal
 */
export type ContractKind = "registry" | "resolver" | "wrapper" | "registrar" | "hca"

/**
 * What the translation knows about the reverted call.
 *
 * @internal
 */
export interface Where {
  readonly contract?: Address | undefined
  readonly functionName?: string | undefined
  readonly contractKind?: ContractKind | undefined
  /** The failure the revert was read from, kept as the reason's cause. */
  readonly cause?: unknown
}

/**
 * The family error for one decoded contract error, given where it happened.
 *
 * @internal
 */
export type Mapper = (
  args: ReadonlyArray<unknown>,
  where: Where
) => (context: EnsforgeError.Context) => EnsforgeError.EnsforgeError

// One builder per family, so each row names its reason once and the family follows from it.
const authorization = (reason: AuthorizationError.Reason) => (context: EnsforgeError.Context) =>
  new AuthorizationError.AuthorizationError({ reason, ...context })
const config = (reason: ConfigError.Reason) => (context: EnsforgeError.Context) =>
  new ConfigError.ConfigError({ reason, ...context })
const dns = (reason: DnsError.Reason) => (context: EnsforgeError.Context) =>
  new DnsError.DnsError({ reason, ...context })
const hca = (reason: HcaError.Reason) => (context: EnsforgeError.Context) =>
  new HcaError.HcaError({ reason, ...context })
const gateway = (reason: GatewayError.Reason) => (context: EnsforgeError.Context) =>
  new GatewayError.GatewayError({ reason, ...context })
const input = (reason: InputError.Reason) => (context: EnsforgeError.Context) =>
  new InputError.InputError({ reason, ...context })
const name = (reason: NameError.Reason) => (context: EnsforgeError.Context) =>
  new NameError.NameError({ reason, ...context })
const registration = (reason: RegistrationError.Reason) => (context: EnsforgeError.Context) =>
  new RegistrationError.RegistrationError({ reason, ...context })
const resolver = (reason: ResolverError.Reason) => (context: EnsforgeError.Context) =>
  new ResolverError.ResolverError({ reason, ...context })
const wallet = (reason: WalletError.Reason) => (context: EnsforgeError.Context) =>
  new WalletError.WalletError({ reason, ...context })

// Revert arguments are decoded against the error's signature, which the table's rows know and TypeScript can't.
const bigintAt = (args: ReadonlyArray<unknown>, index: number): bigint | undefined => {
  const value = args[index]

  return Predicate.isBigInt(value) ? value : undefined
}
const hexAt = (args: ReadonlyArray<unknown>, index: number): Hex | undefined => {
  const value = args[index]

  return isHex(value) ? value : undefined
}

const roleNames = (bitmap: bigint, kind: ContractKind | undefined): ReadonlyArray<string> =>
  kind === "registry" || kind === "resolver" ? namesOf(bitmap, kind) : []

const missingRoles: Mapper = (args, where) => {
  const roles = bigintAt(args, 1) ?? BigInt(0)

  return authorization(
    new AuthorizationError.MissingRoles({
      roles,
      roleNames: roleNames(roles, where.contractKind),
      resource: bigintAt(args, 0),
      cause: where.cause
    })
  )
}
const cannotGrantRoles: Mapper = (args, where) => {
  const roles = bigintAt(args, 1) ?? BigInt(0)

  return authorization(
    new AuthorizationError.CannotGrantRoles({
      roles,
      roleNames: roleNames(roles, where.contractKind),
      cause: where.cause
    })
  )
}
const notOwner: Mapper = (_, where) => authorization(new AuthorizationError.NotOwner({ cause: where.cause }))
const notApproved: Mapper = (_, where) => authorization(new AuthorizationError.NotApproved({ cause: where.cause }))
const nameNotAvailable: Mapper = (_, where) => name(new NameError.NameNotAvailable({ cause: where.cause }))
const dnssecProofFailed: Mapper = (_, where) => dns(new DnsError.DnssecProofFailed({ cause: where.cause }))
const upgradeNotApproved: Mapper = (_, where) => input(new InputError.UpgradeNotApproved({ cause: where.cause }))
const gatewayAnswerInvalid = (detail: string): Mapper => (_, where) =>
  gateway(new GatewayError.GatewayResponseInvalid({ detail, cause: where.cause }))

// An L2 resolver's verifier rejecting the gateway's proof of L2 state.
const proofNotVerified = gatewayAnswerInvalid("the proof of the L2 state did not verify on L1")

// The Universal Resolver and the ENSv1 bridge name the DNS-encoded name they found no usable resolver for, which
// need not be the name read: a primary name's forward check reads another.
const revertedName = (args: ReadonlyArray<unknown>): string | undefined => {
  const packet = hexAt(args, 0)
  if (packet === undefined) return undefined

  const bytes = hexToBytes(packet)
  const labels: Array<string> = []
  let offset = 0
  while (offset < bytes.length && bytes[offset] !== 0) {
    const length = bytes[offset] ?? 0
    labels.push(new TextDecoder().decode(bytes.slice(offset + 1, offset + 1 + length)))
    offset += length + 1
  }

  return labels.length === 0 ? undefined : labels.join(".")
}

const resolverNotFound: Mapper = (args, where) =>
  resolver(new ResolverError.ResolverNotFound({ ensName: revertedName(args), cause: where.cause }))

// ERC-5559 and ERC-7884: where a resolver that does not store records on this chain sends writes.
const elsewhereOnChain: Mapper = (args, where) => {
  const contract = args[1]

  return resolver(
    new ResolverError.ResolverOffchain({
      storage: "chain",
      chainId: bigintAt(args, 0),
      contract: Predicate.isString(contract) && isHex(contract) ? contract : undefined,
      cause: where.cause
    })
  )
}
const elsewhereOnGateway: Mapper = (args, where) => {
  const url = args[1]

  return resolver(
    new ResolverError.ResolverOffchain({
      storage: "gateway",
      url: Predicate.isString(url) ? url : undefined,
      cause: where.cause
    })
  )
}

/**
 * Contract error name → ensforge error. `ResolverError`, `ResolutionError` and `WrappedError::` are unwrapped before
 * this table is consulted.
 *
 * @internal
 */
export const revertMap: { readonly [errorName: string]: Mapper } = {
  EACUnauthorizedAccountRoles: missingRoles,
  EACCannotGrantRoles: cannotGrantRoles,
  EACCannotRevokeRoles: cannotGrantRoles,
  EACInvalidRoleBitmap: (args, where) => input(new InputError.InvalidRoles({ input: args[0], cause: where.cause })),
  // Each role counts its holders in four bits.
  EACMaxAssignees: (args, where) =>
    input(new InputError.InvalidRoles({ input: args[1], detail: "a role already has 15 holders", cause: where.cause })),
  EACInvalidAccount: (_, where) =>
    input(
      new InputError.InvalidAddress({
        input: "0x0000000000000000000000000000000000000000",
        detail: "roles cannot be granted to the zero address",
        cause: where.cause
      })
    ),
  // NameWrapper's `Unauthorised(node, addr)`: not the name's owner. The L2 reverse registrar's `Unauthorised()`:
  // neither the address nor its Ownable owner.
  Unauthorised: (args, where) =>
    args.length === 0
      ? authorization(
        new AuthorizationError.NotApproved({
          detail: "only the address itself or, for a contract, its Ownable owner may set its primary name",
          cause: where.cause
        })
      )
      : authorization(new AuthorizationError.NotOwner({ cause: where.cause })),
  OwnableUnauthorizedAccount: notOwner,
  ERC1155InsufficientBalance: notOwner,
  WrappedOwnerMismatch: notOwner,
  PermissionDenied: notOwner,
  ERC1155MissingApprovalForAll: notApproved,
  // A contract owner without `onERC1155Received` cannot hold the name's token.
  ERC1155InvalidReceiver: (args, where) =>
    input(
      new InputError.InvalidAddress({
        input: args[0],
        detail: "the owner's code does not accept ERC-1155 tokens",
        cause: where.cause
      })
    ),
  UnauthorizedNamer: notApproved,
  NotApprovedOperator: notApproved,
  // contracts-v2 #508: the factory's own check of a new HCA now reverts in the VerifiableFactory (D5). Raised by any
  // proxy deployment; only an HCA deployment knows it is one.
  InitializationFailed: (args, where) => (context) =>
    where.contractKind === "hca"
      ? hca(
        new HcaError.HcaNotVerified({
          problems: ["untrusted-implementation"],
          detail: "the HCA factory could not initialize the account",
          cause: where.cause
        })
      )(context)
      : new ChainError.ChainError({
        reason: new ChainError.ContractReverted({ errorName: "InitializationFailed", args, cause: where.cause }),
        ...context
      }),
  // Factories deployed before #508 check the account themselves.
  UnexpectedHCAImplementation: (_, where) =>
    hca(
      new HcaError.HcaNotVerified({
        problems: ["untrusted-implementation"],
        detail: "the HCA factory deployed another implementation than asked",
        cause: where.cause
      })
    ),
  UnexpectedHCAOwner: (_, where) =>
    hca(new HcaError.HcaNotVerified({ problems: ["owner-mismatch"], cause: where.cause })),
  HCAOwnerUnavailable: (args, where) => {
    const address = args[0]

    return hca(
      new HcaError.HcaNotVerified({
        address: Predicate.isString(address) && isAddress(address, { strict: false }) ? address : undefined,
        problems: ["owner-unavailable"],
        cause: where.cause
      })
    )
  },
  HCAImplementationNotApproved: (_, where) => (context) =>
    hca(
      new HcaError.HcaUnavailable({
        chainId: context.chainId ?? 0,
        detail: "the HCA factory no longer deploys the deployment's implementation",
        cause: where.cause
      })
    )(context),
  CallerNotOwner: (_, where) =>
    authorization(new AuthorizationError.NotOwner({ detail: "only the HCA's owner may call it", cause: where.cause })),
  HCADeploymentNotTrusted: (_, where) =>
    authorization(
      new AuthorizationError.NotApproved({ detail: "the sender is not an HCA the adapter trusts", cause: where.cause })
    ),
  HCAOwnerMismatch: (_, where) =>
    authorization(
      new AuthorizationError.NotApproved({ detail: "the HCA belongs to another account", cause: where.cause })
    ),
  NotOwnerOfContract: (_, where) =>
    authorization(
      new AuthorizationError.NotApproved({
        detail: "the claim's signer is not the contract's Ownable owner",
        cause: where.cause
      })
    ),
  OperationProhibited: (_, where) => authorization(new AuthorizationError.FuseBurned({ cause: where.cause })),
  TransferDisallowed: (_, where) => authorization(new AuthorizationError.TransferDisallowed({ cause: where.cause })),
  NoNFTAllowed: (_, where) =>
    authorization(
      new AuthorizationError.TransferDisallowed({
        detail: "Hosted Contract Accounts accept no name tokens",
        cause: where.cause
      })
    ),
  TransferUnsafeWithMultipleAssignees: (_, where) =>
    authorization(
      new AuthorizationError.TransferDisallowed({ detail: "other accounts hold roles on the name", cause: where.cause })
    ),
  // Reverse registrars (`SignatureUtils`) and Hosted Contract Accounts. DNSSEC reports signatures it cannot verify
  // as `NoMatchingProof` instead.
  InvalidSignature: (_, where) => authorization(new AuthorizationError.SignatureInvalid({ cause: where.cause })),
  // DNSSEC's `SignatureExpired(expiration, now)` is an expired RRSIG; the reverse registrars' `SignatureExpired()`
  // an expired name claim.
  SignatureExpired: (args, where) =>
    args.length === 0
      ? authorization(new AuthorizationError.SignatureExpired({ cause: where.cause }))
      : dns(new DnsError.DnssecProofFailed({ detail: "an RRSIG has expired", cause: where.cause })),
  NameNotAvailable: nameNotAvailable,
  LabelAlreadyRegistered: nameNotAvailable,
  LabelAlreadyReserved: (_, where) => name(new NameError.NameReserved({ cause: where.cause })),
  LabelExpired: (_, where) => name(new NameError.NameExpired({ cause: where.cause })),
  NameNotRenewable: (_, where) => name(new NameError.NameNotRenewable({ cause: where.cause })),
  NameIsLocked: (_, where) => name(new NameError.NameLocked({ cause: where.cause })),
  // The NameWrapper no longer holds the node: never wrapped, or an emancipated child that lapsed.
  NameIsNotWrapped: (_, where) => name(new NameError.NameNotWrapped({ cause: where.cause })),
  // NameWrapper unwraps: a `.eth` second-level name unwraps through `unwrapETH2LD`, and never to the NameWrapper or
  // (outside `.eth`) the zero address.
  IncompatibleParent: (_, where) =>
    name(
      new NameError.UnsupportedProtocol({
        operation: "NameWrapper.wrap or unwrap",
        detail: "a .eth second-level name is wrapped through the registrar and unwrapped with unwrapETH2LD",
        cause: where.cause
      })
    ),
  IncorrectTargetOwner: (args, where) =>
    input(
      new InputError.InvalidAddress({
        input: args[0],
        detail: "an unwrapped name's owner is neither the zero address nor the NameWrapper",
        cause: where.cause
      })
    ),
  NameRequiresMigration: (_, where) => name(new NameError.NameRequiresMigration({ cause: where.cause })),
  ParentNotMigrated: (_, where) => name(new NameError.ParentNotMigrated({ cause: where.cause })),
  NameNotLocked: (_, where) => name(new NameError.NameNotLocked({ cause: where.cause })),
  TransferUnsafeUntilRegistryIsEmancipated: (_, where) =>
    name(new NameError.RegistryNotEmancipated({ cause: where.cause })),
  // ENSv2 commitment errors carry (commitment, bound, now); ENSv1 errors carry only the commitment.
  CommitmentTooNew: (args, where) =>
    registration(
      new RegistrationError.CommitmentTooNew({
        commitment: hexAt(args, 0),
        readyAt: bigintAt(args, 1),
        cause: where.cause
      })
    ),
  CommitmentTooOld: (args, where) =>
    registration(
      new RegistrationError.CommitmentTooOld({
        commitment: hexAt(args, 0),
        expiresAt: bigintAt(args, 1),
        cause: where.cause
      })
    ),
  UnexpiredCommitmentExists: (args, where) =>
    registration(new RegistrationError.CommitmentExists({ commitment: hexAt(args, 0), cause: where.cause })),
  CommitmentNotFound: (args, where) =>
    registration(new RegistrationError.CommitmentNotFound({ commitment: hexAt(args, 0), cause: where.cause })),
  DurationTooShort: (args, where) =>
    registration(new RegistrationError.DurationTooShort({ duration: bigintAt(args, 0), cause: where.cause })),
  PaymentTokenNotSupported: (args, where) => {
    const token = args[0]

    return registration(
      new RegistrationError.PaymentTokenUnsupported({
        token: Predicate.isString(token) && isHex(token) ? token : undefined,
        cause: where.cause
      })
    )
  },
  CannotReduceExpiry: (_, where) => input(new InputError.InvalidExpiry({ cause: where.cause })),
  CannotSetPastExpiry: (_, where) => input(new InputError.InvalidExpiry({ cause: where.cause })),
  SignatureExpiryTooHigh: (_, where) =>
    input(
      new InputError.InvalidExpiry({
        detail: "a signature may expire at most one hour after the chain's current time",
        cause: where.cause
      })
    ),
  NotValid: (args, where) =>
    input(
      new InputError.InvalidName({ input: args[0], detail: "the registrar refuses the label", cause: where.cause })
    ),
  PrimaryNameNotNormalized: (args, where) =>
    input(
      new InputError.InvalidName({ input: args[0], detail: "the primary name is not normalized", cause: where.cause })
    ),
  // The L2 reverse registrar: a name claim that does not list this chain's coin type.
  CoinTypeNotFound: (_, where) =>
    input(
      new InputError.InvalidCoinType({
        input: undefined,
        detail: "the signed claim does not cover this chain",
        cause: where.cause
      })
    ),
  InvalidRecord: (_, where) =>
    input(
      new InputError.InvalidRecordValue({
        input: undefined,
        record: "link target",
        detail: "the link target has no records on this resolver",
        cause: where.cause
      })
    ),
  UpgradeTargetNotApproved: upgradeNotApproved,
  InvalidUpgradeTarget: upgradeNotApproved,
  NestedUpgradeNotAllowed: (_, where) =>
    input(new InputError.UpgradeNotApproved({ detail: "an upgrade cannot call another upgrade", cause: where.cause })),
  InsufficientValue: (_, where) => wallet(new WalletError.InsufficientEth({ cause: where.cause })),
  ERC20InsufficientBalance: (args, where) =>
    wallet(
      new WalletError.InsufficientTokenBalance({
        available: bigintAt(args, 1),
        required: bigintAt(args, 2),
        cause: where.cause
      })
    ),
  ERC20InsufficientAllowance: (args, where) =>
    wallet(
      new WalletError.InsufficientAllowance({
        available: bigintAt(args, 1),
        required: bigintAt(args, 2),
        cause: where.cause
      })
    ),
  UnsupportedResolverProfile: (args, where) =>
    resolver(new ResolverError.ResolverProfileUnsupported({ selector: hexAt(args, 0), cause: where.cause })),
  ResolverNotFound: resolverNotFound,
  // A resolver address without code: misconfigured, unlike a name without a resolver.
  ResolverNotContract: (args, where) => {
    const address = args[1]

    return Predicate.isString(address) && isAddress(address, { strict: false })
      ? resolver(
        new ResolverError.ResolverNotDeployed({ resolver: address, ensName: revertedName(args), cause: where.cause })
      )
      : resolverNotFound(args, where)
  },
  // The ENSv1 bridge (ENSV1Resolver) finds no usable ENSv1 resolver for the name.
  UnreachableName: resolverNotFound,
  ReverseAddressMismatch: (_, where) => resolver(new ResolverError.PrimaryNameMismatch({ cause: where.cause })),
  StorageHandledByL2: elsewhereOnChain,
  OperationHandledOnchain: elsewhereOnChain,
  StorageHandledByOffChainDatabase: elsewhereOnGateway,
  OperationHandledOffchain: elsewhereOnGateway,
  HttpError: (args, where) => {
    const message = args[1]

    return gateway(
      new GatewayError.GatewayRequestFailed({
        status: Number(bigintAt(args, 0) ?? args[0]),
        detail: Predicate.isString(message) && message !== "" ? `the gateway said: ${message}` : undefined,
        cause: where.cause
      })
    )
  },
  InvalidOffchainLookup: (_, where) => gateway(new GatewayError.OffchainLookupInvalid({ cause: where.cause })),
  // EIP-3668 clients follow only a lookup whose sender is the contract they called, so one from that contract means
  // CCIP-Read is disabled; any other sender (a registry reverting under the Universal Resolver) is a lookup no
  // client may follow.
  OffchainLookup: (args, where) => {
    const sender = args[0]

    return Predicate.isString(sender) && isHex(sender) && where.contract !== undefined
        && !isAddressEqual(sender, where.contract)
      ? gateway(new GatewayError.OffchainLookupInvalid({ sender, cause: where.cause }))
      : config(new ConfigError.CcipReadDisabled({ cause: where.cause }))
  },
  InvalidBatchGatewayResponse: gatewayAnswerInvalid("the batch gateway's answer is malformed"),
  UnsafeBatchGatewayResponse: gatewayAnswerInvalid("the batch gateway's answer is unsafe"),
  CommitTooOld: proofNotVerified,
  CommitTooNew: proofNotVerified,
  InvalidProof: proofNotVerified,
  GameNotFound: proofNotVerified,
  InvalidGameTypeBitMask: proofNotVerified,
  OutputNotFound: proofNotVerified,
  TooManyProofs: proofNotVerified,
  RequestOverflow: proofNotVerified,
  InvalidRequest: proofNotVerified,
  InvalidStackIndex: proofNotVerified,
  InvalidOutputIndex: proofNotVerified,
  StackOverflow: proofNotVerified,
  DataMissing: proofNotVerified,
  DataIsNotMod32: proofNotVerified,
  LengthNotMod32: proofNotVerified,
  MaxTreeLeafIndexExceed: proofNotVerified,
  WrongBytesLength: proofNotVerified,
  WrongProofLength: proofNotVerified,
  TLDNotPublic: (_, where) => dns(new DnsError.TldNotPublic({ cause: where.cause })),
  InvalidPublicSuffix: (_, where) => dns(new DnsError.TldNotPublic({ cause: where.cause })),
  StaleProof: (_, where) => dns(new DnsError.ProofStale({ cause: where.cause })),
  // DNSRegistrar's only use: a domain above the name is owned by neither it nor a registrar it replaced.
  PreconditionNotMet: (_, where) => dns(new DnsError.TldNotManaged({ cause: where.cause })),
  NoOwnerRecordFound: (_, where) => dns(new DnsError.DnsRecordMissing({ cause: where.cause })),
  InvalidClass: dnssecProofFailed,
  InvalidLabelCount: dnssecProofFailed,
  InvalidProofType: dnssecProofFailed,
  InvalidRRSet: dnssecProofFailed,
  InvalidSignerName: dnssecProofFailed,
  NoMatchingProof: dnssecProofFailed,
  ProofNameMismatch: dnssecProofFailed,
  SignatureNotValidYet: dnssecProofFailed,
  SignatureTypeMismatch: dnssecProofFailed
}

/**
 * `require` messages of ENSv1 contracts (`Error(string)` reverts) → ensforge error, for the checks those contracts
 * make without custom errors.
 *
 * @internal
 */
export const requireMap: { readonly [message: string]: Mapper } = {
  // NameWrapper.approve: only the token holder or an operator may approve.
  "ERC721: approve caller is not token owner or approved for all": notOwner,
  // BaseRegistrar transfers, including wrapping a .eth name by sending its token.
  "ERC721: caller is not token owner or approved": notOwner,
  // NameWrapper (ERC1155Fuse) transfers by an account that is neither the holder nor its operator, such as
  // MigrationHelper after the holder revoked its approval.
  "ERC1155: caller is not owner nor approved": notApproved,
  // ReverseRegistrar.setNameForAddr: the address itself, its operator, a controller, or a contract's Ownable owner.
  "ReverseRegistrar: Caller is not a controller or authorised by address or the address itself": notApproved,
  // viem's local batch gateway answers a failed gateway request without an HTTP status as `Error(shortMessage)` of
  // the viem error. The ENSv1 bridge follows ENSv1 lookups itself, so for bridged names it arrives inside
  // `ResolverError`, like a resolver's own revert: these apply at any depth.
  "HTTP request failed.": (_, where) => gateway(new GatewayError.GatewayRequestFailed({ cause: where.cause })),
  "The request took too long to respond.": (_, where) =>
    gateway(new GatewayError.GatewayRequestFailed({ detail: "the gateway timed out", cause: where.cause })),
  "Offchain gateway response is malformed. Response data must be a hex value.": gatewayAnswerInvalid(
    "the answer is not hex"
  )
}
