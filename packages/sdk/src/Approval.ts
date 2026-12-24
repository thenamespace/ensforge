/**
 * Approvals: operators approved for all of an owner's names, the address approved for one name's token, and resolver
 * delegates; reads and writes, on ENSv1, ENSv2 and the Basenames and Linea L2s.
 *
 * @stability stable
 * @since 1.3.0
 */
import type { Address } from "viem"

import type * as AuthorizationError from "./AuthorizationError.ts"
import type * as ConfigError from "./ConfigError.ts"
import type * as Ensforge from "./Ensforge.ts"
import type * as InputError from "./InputError.ts"
import * as reads from "./internal/approval/reads.ts"
import { run } from "./internal/run.ts"
import * as writes from "./internal/write/write.ts"
import type * as NameError from "./NameError.ts"
import type * as ResolverError from "./ResolverError.ts"
import type * as WalletError from "./WalletError.ts"
import type * as Write from "./Write.ts"

/**
 * A contract operators are approved on: ENSv1's `"registry"`, `"registrar"` (the `.eth` BaseRegistrar) or
 * `"wrapper"` (the NameWrapper), or any contract by address, such as an ENSv2 registry.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type Contract = "registry" | "registrar" | "wrapper" | Address

/**
 * The contract of an operator read or write: given directly, or as the contract that holds a name. Exactly one of
 * `contract` and `name`.
 *
 * **Details**
 *
 * - With `name`: the name's ENSv2 registry, the NameWrapper for a wrapped name, the BaseRegistrar for an unwrapped
 *   `.eth` second-level name, the ENSv1 registry for an unwrapped subname. An L2 name's token contract on its L2, or
 *   the Basenames registry for a Basenames subname.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type OperatorContract =
  | { readonly contract: Contract; readonly name?: undefined }
  | { readonly name: string; readonly contract?: undefined }

/**
 * Aborts a Promise read: it rejects with `signal.reason` and stops its requests.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export interface SignalOption {
  readonly signal?: AbortSignal | undefined
}

/**
 * Types of `Approval.getOperator`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getOperator {
  /**
   * What `Approval.getOperator` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & OperatorContract & {
    /** The account that grants the approval. */
    readonly owner: Address
    /** The account that may be approved. */
    readonly operator: Address
  }
}

/**
 * Whether an operator may act for everything an owner holds on a contract (`isApprovedForAll`).
 *
 * **Details**
 *
 * - An operator acts for every name the owner holds on that contract, not only `name`.
 * - On an ENSv2 registry an operator gets every role the owner holds on its names, and roles cannot revoke it.
 *
 * **Example** (Checking a NameWrapper operator)
 *
 * ```ts
 * import { Approval, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const approved = await Approval.getOperator(ens, { owner: "0xA11ce…", operator: "0xB0b…", contract: "wrapper" })
 * ```
 *
 * @see setOperator
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getOperator = (ens: Ensforge.Ensforge, options: getOperator.Parameters & SignalOption): Promise<boolean> =>
  run(reads.getOperator(ens, options), options)

/**
 * Types of `Approval.getToken`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getToken {
  /**
   * What `Approval.getToken` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & { readonly name: string }
}

/**
 * The address approved for one name's token (`getApproved`), or `null` for none.
 *
 * **Details**
 *
 * - Tokens with an approval: wrapped ENSv1 names (NameWrapper), unwrapped `.eth` second-level names (BaseRegistrar),
 *   and L2 names with a token. ENSv2 names and unwrapped subnames fail with `NameError` (`UnsupportedProtocol`).
 * - A name nobody holds, or an expired token, has no approval: `null`.
 *
 * **Gotchas**
 *
 * - On a wrapped name the approved address may only extend the expiry of the name's subnames, with `Subname.update`;
 *   it cannot transfer the name or change its records.
 *
 * **Example** (Reading a token approval)
 *
 * ```ts
 * import { Approval, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const approved = await Approval.getToken(ens, { name: "nick.eth" })
 * ```
 *
 * @see setToken
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getToken = (
  ens: Ensforge.Ensforge,
  options: getToken.Parameters & SignalOption
): Promise<Address | null> => run(reads.getToken(ens, options), options)

/**
 * Types of `Approval.getDelegate`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace getDelegate {
  /**
   * What `Approval.getDelegate` reads.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Parameters = Ensforge.Ensforge.BlockOptions & {
    readonly name: string
    /** The account that may be the name's delegate. */
    readonly delegate: Address
    /** The owner whose delegate it is. The owner the name's resolver authorizes by default. */
    readonly owner?: Address | undefined
  }
}

/**
 * Whether an account is a delegate of a name on its resolver (`isApprovedFor`): it may write the name's records.
 *
 * **Details**
 *
 * - A resolver keeps delegates per owner: after the name changes hands, the old owner's delegates no longer count.
 * - A resolver without delegates, such as a PermissionedResolver, answers `false`.
 * - A Basenames or Linea name's delegates are read on its L2. Other L2 families fail with `NameError` (`NameExternal`).
 * - A name without a resolver fails with `ResolverError` (`ResolverNotFound`).
 *
 * **Example** (Checking a delegate)
 *
 * ```ts
 * import { Approval, Ensforge } from "@ensforge/sdk"
 * import { mainnet } from "viem/chains"
 *
 * const ens = Ensforge.make({ chain: mainnet })
 * const delegated = await Approval.getDelegate(ens, { name: "nick.eth", delegate: "0xB0b…" })
 * ```
 *
 * @see setDelegate
 * @stability stable
 * @category reading
 * @since 1.3.0
 */
export const getDelegate = (ens: Ensforge.Ensforge, options: getDelegate.Parameters & SignalOption): Promise<boolean> =>
  run(reads.getDelegate(ens, options), options)

/**
 * What the approval writes fail with before signing.
 *
 * @stability stable
 * @category models
 * @since 1.3.0
 */
export type ErrorType =
  | InputError.InputError
  | NameError.NameError
  | ResolverError.ResolverError
  | AuthorizationError.AuthorizationError
  | ConfigError.ConfigError
  | WalletError.WalletError

/**
 * Types of `Approval.setOperator`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setOperator {
  /**
   * What `Approval.setOperator` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export type Options = OperatorContract & {
    readonly operator: Address
    /** `true` approves the operator, `false` revokes it. */
    readonly approved: boolean
  }
}

/**
 * Approves or revokes an operator for everything the signer holds on a contract (`setApprovalForAll`).
 *
 * **Details**
 *
 * - With `name`, the write goes to the contract that holds the name, on its L2 for an L2 name. It still covers every
 *   name the signer holds there.
 *
 * **Gotchas**
 *
 * - An operator on an ENSv2 registry gets every role the signer holds there, and `Role.revoke` cannot take them away:
 *   only `approved: false` does.
 *
 * **Example** (Approving an operator for all names)
 *
 * ```ts import.meta.vitest
 * import { Approval } from "@ensforge/sdk"
 *
 * const write = Approval.setOperator({ contract: "wrapper", operator: "0x0000000000000000000000000000000000000001", approved: true })
 *
 * write.operation // => "Approval.setOperator"
 * ```
 *
 * @see getOperator
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setOperator = (options: setOperator.Options): Write.Write<void, ErrorType> =>
  writes.lazy(
    "Approval.setOperator",
    options,
    () => import("./internal/approval/plans.ts").then((planner) => planner.setOperator(options))
  ) as Write.Write<void, ErrorType>

/**
 * Types of `Approval.setToken`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setToken {
  /**
   * What `Approval.setToken` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    /** The address to approve for the name's token, or `null` to clear the approval. */
    readonly to: Address | null
  }
}

/**
 * Approves an address for one name's token (`approve`), or clears the approval.
 *
 * **Details**
 *
 * - The token is the NameWrapper's for a wrapped name, the BaseRegistrar's for an unwrapped `.eth` second-level name,
 *   and the token of a name in an L2 namespace, approved on its L2. Other names, Basenames subnames among them, fail
 *   with `NameError` (`UnsupportedProtocol`).
 * - The signer must hold the token or be its holder's operator; the token's approved address cannot approve another.
 *
 * **Gotchas**
 *
 * - A wrapped name that burned `cannotApprove` keeps its approval forever, through transfers: the write fails with
 *   `AuthorizationError` (`FuseBurned`).
 * - On a wrapped name the approved address may only extend a child's expiry; it gets no other control.
 *
 * **Example** (Clearing a token approval)
 *
 * ```ts import.meta.vitest
 * import { Approval } from "@ensforge/sdk"
 *
 * Approval.setToken({ name: "alice.eth", to: null }).operation // => "Approval.setToken"
 * ```
 *
 * @see getToken
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setToken = (options: setToken.Options): Write.Write<void, ErrorType> =>
  writes.lazy(
    "Approval.setToken",
    options,
    () => import("./internal/approval/plans.ts").then((planner) => planner.setToken(options))
  ) as Write.Write<void, ErrorType>

/**
 * Types of `Approval.setDelegate`.
 *
 * @stability stable
 * @since 1.3.0
 */
export declare namespace setDelegate {
  /**
   * What `Approval.setDelegate` changes.
   *
   * @stability stable
   * @category models
   * @since 1.3.0
   */
  export interface Options {
    readonly name: string
    readonly delegate: Address
    /** `true` approves the delegate, `false` revokes it. */
    readonly approved: boolean
  }
}

/**
 * Approves or revokes a delegate that may write one name's records on its resolver (`approve(node, delegate)`).
 *
 * **Details**
 *
 * - Only the owner the resolver authorizes may approve: anyone else fails with `AuthorizationError` (`NotOwner`), since
 *   the resolver would keep the approval under them and never honour it.
 * - A Basenames or Linea name's delegate is approved on its L2.
 * - A PermissionedResolver has roles, not delegates: it fails with `ResolverError` (`ResolverProfileUnsupported`).
 *   Use `Permission.setRecordAccess`.
 *
 * **Gotchas**
 *
 * - A delegate is kept per owner: when the name changes hands, the delegate loses access.
 *
 * **Example** (Letting a collaborator write records)
 *
 * ```ts import.meta.vitest
 * import { Approval } from "@ensforge/sdk"
 *
 * const write = Approval.setDelegate({
 *   name: "alice.eth",
 *   delegate: "0x0000000000000000000000000000000000000001",
 *   approved: true
 * })
 *
 * write.operation // => "Approval.setDelegate"
 * ```
 *
 * @see getDelegate
 * @stability stable
 * @category writing
 * @since 1.3.0
 */
export const setDelegate = (options: setDelegate.Options): Write.Write<void, ErrorType> =>
  writes.lazy(
    "Approval.setDelegate",
    options,
    () => import("./internal/approval/plans.ts").then((planner) => planner.setDelegate(options))
  ) as Write.Write<void, ErrorType>
