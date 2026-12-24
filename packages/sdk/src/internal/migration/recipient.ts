import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Str from "effect/String"
import { type Address, encodeFunctionData, isAddressEqual, toFunctionSelector, zeroAddress } from "viem"
import { call } from "viem/actions"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Migration from "../../Migration.ts"
import * as MigrationError from "../../MigrationError.ts"
import * as ResolverError from "../../ResolverError.ts"
import { requireAddress } from "../address.ts"
import { fromViem } from "../errors/fromViem.ts"
import { hasCode } from "../reverse/calls.ts"
import { blockOf, type Reader } from "../rpc/reader.ts"
import type { Inspection } from "./model.ts"

const accepted = toFunctionSelector("onERC1155Received(address,address,uint256,uint256,bytes)")

/**
 * L28: whether `recipient` can receive a name's ENSv2 token from `registry`. An account without code always can. A
 * contract, or an EIP-7702 account, must answer `onERC1155Received` with its selector, as the registry checks when it
 * mints. A revert, or any other answer, means it cannot; a failing RPC fails the read.
 *
 * @internal
 */
export const canReceive = Effect.fnUntraced(function*(
  reader: Reader,
  recipient: Address,
  options: { readonly registry: Address; readonly from: Address }
): Effect.fn.Return<boolean, EnsforgeError.EnsforgeError> {
  if (!(yield* hasCode(reader, recipient))) return true

  const context = { ...reader.context, contract: recipient, functionName: "onERC1155Received" }

  return yield* Effect.tryPromise({
    try: () =>
      call(reader.client, {
        account: options.registry,
        to: recipient,
        data: encodeFunctionData({
          abi: Abis.shared.erc1155Receiver,
          functionName: "onERC1155Received",
          args: [options.registry, options.from, BigInt(0), BigInt(1), "0x"]
        }),
        ...blockOf(reader)
      }),
    catch: (cause) => fromViem(cause, context)
  }).pipe(
    Effect.map((result) => Str.slice(0, 10)(result.data ?? "0x") === accepted),
    // A transport failure says nothing about the recipient; anything the call itself answered does.
    Effect.catchIf(
      (error) => error._tag !== "ChainError" || error.reason._tag === "ContractReverted",
      () => Effect.succeed(false)
    )
  )
})

/**
 * Refuses an `owner` or `resolver` that is no address, the zero owner, and a resolver without code: the transfer that
 * would set them cannot be undone.
 *
 * @internal
 */
export const requireTargets = Effect.fnUntraced(function*(
  reader: Reader,
  options: Pick<Migration.migrate.Options, "owner" | "resolver">
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const { owner, resolver } = options
  if (
    owner !== undefined
    && isAddressEqual(yield* Effect.fromResult(requireAddress(owner, "owner", reader.context)), zeroAddress)
  ) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidAddress({ input: owner, detail: "a name cannot migrate to nobody" }),
      ...reader.context
    })
  }
  if (resolver === undefined || resolver === "new" || resolver === "owned" || resolver === "keep") return

  const address = yield* Effect.fromResult(requireAddress(resolver, "resolver", reader.context))
  if (yield* hasCode(reader, address)) return

  return yield* new ResolverError.ResolverError({
    reason: new ResolverError.ResolverNotDeployed({ resolver: address }),
    ...reader.context
  })
})

/**
 * The ENSv2 owner a migrating name gets: the caller's `owner`, else the holder of its token, else the signer. Never
 * the route's account: an HCA refuses ERC-1155 tokens (`NoNFTAllowed`), and in grace the registrar reports no holder.
 *
 * @internal
 */
export const newOwner = (
  options: { readonly owner?: Address | undefined },
  inspection: Inspection,
  signer: Address
): Address => options.owner ?? inspection.holder ?? signer

/**
 * Refuses, before anything is sent, a migration whose new owner cannot receive one of its names' ENSv2 tokens: the
 * registry mints each name to it, from the name's holder.
 *
 * @internal
 */
export const requireReceiver = Effect.fnUntraced(function*(
  reader: Reader,
  inspections: ReadonlyArray<Inspection>,
  options: { readonly owner: Address | undefined; readonly signer: Address }
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const ethRegistry = reader.ens.deployment.v2?.contracts.ethRegistry
  for (const inspection of inspections) {
    const { status, holder } = inspection
    const registry = status.after.registry ?? ethRegistry
    if (status.status === "migrated" || registry === undefined) continue

    const owner = newOwner(options, inspection, options.signer)
    if (yield* canReceive(reader, owner, { registry, from: holder ?? options.signer })) continue

    return yield* new MigrationError.MigrationError({
      reason: new MigrationError.NotEligible({
        name: status.name,
        blockers: ["recipient-cannot-receive"],
        detail: `${owner} does not accept ERC-1155 tokens; migrate to another owner`
      }),
      ...reader.context,
      ensName: status.name
    })
  }
})
