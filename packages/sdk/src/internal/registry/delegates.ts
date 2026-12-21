import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, isAddressEqual } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as IndexerError from "../../IndexerError.ts"
import type * as Plan from "../../Plan.ts"
import { callIndexer } from "../indexer/call.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"

// Role bits without their admin bits: EnhancedAccessControl keeps each admin role 128 bits above its role.
const roleBits = (BigInt(1) << BigInt(128)) - BigInt(1)
const nybbles = Arr.makeBy(32, (index) => BigInt(index * 4))
const versionMask = BigInt(0xffffffff)

/**
 * The token ID after `regenerations` role changes bump its version, its low 32 bits, which wrap.
 *
 * @internal
 */
export const regeneratedTokenId = (tokenId: bigint, regenerations: number): bigint =>
  (tokenId & ~versionMask) | (((tokenId & versionMask) + BigInt(regenerations)) & versionMask)

/**
 * Roles accounts other than a name's owner hold on it, and the revocations that remove them before a transfer.
 *
 * @internal
 */
export interface Delegates {
  /** Roles at least one account other than the owner still holds on the name, one bit each. */
  readonly retained: bigint
  /** `revokeRoles` calls on the registry, in order, to send before the move. */
  readonly revokes: ReadonlyArray<Plan.Call>
  /** How many of `revokes` change a regeneration role, each bumping the token ID's version. */
  readonly regenerations: number
}

/**
 * Who else holds roles on an ENSv2 name, from its assignee counts on chain. With `revoke`, the indexer nominates the
 * holders, each is read on chain, and together they must account for every count, else `IndexerBehind`. The sender
 * revokes what its admin roles on the name or at the registry's root allow; anything left is `retained`.
 *
 * @internal
 */
export const delegatesOf = Effect.fnUntraced(function*(reader: Reader, options: {
  readonly name: string
  readonly registry: Address
  readonly resource: bigint
  readonly tokenId: bigint
  readonly owner: Address
  readonly sender: Address
  readonly revoke: boolean
}): Effect.fn.Return<Delegates, EnsforgeError.EnsforgeError> {
  const registry = { address: options.registry, abi: Abis.v2.permissionedRegistry, contractKind: "registry" } as const
  const rolesOf = (account: Address, resource = options.resource) =>
    readContract(reader, { ...registry, functionName: "roles", args: [resource, account] })

  const { counts, ownerRoles } = yield* Effect.all({
    counts: Effect.map(
      readContract(reader, {
        ...registry,
        functionName: "getAssigneeCount",
        args: [options.resource, Roles.enhancedAccessControl.allRoles & roleBits]
      }),
      ([counts]) => counts
    ),
    ownerRoles: rolesOf(options.owner)
  }, { concurrency: "unbounded" })

  // Per role, how many holders there are beyond the owner: a nybble of `counts` each.
  const others = nybbles.map((shift) => {
    const count = (counts >> shift) & BigInt(0xf)
    const owner = (ownerRoles >> shift) & BigInt(1)

    return { shift, extra: count > owner ? count - owner : BigInt(0) }
  })
  const retained = Arr.reduce(
    others,
    BigInt(0),
    (held, { extra, shift }) => extra > BigInt(0) ? held | (BigInt(1) << shift) : held
  )
  if (retained === BigInt(0) || !options.revoke) return { retained, revokes: [], regenerations: 0 }

  const context = { ...reader.context, ensName: options.name }
  const candidates: Array<Address> = []
  let cursor: string | undefined
  do {
    const page = yield* callIndexer(reader.ens, "getPermissions", { name: options.name, limit: 200, cursor }, context)
    for (const row of page.items) {
      const known = isAddressEqual(row.address, options.owner)
        || candidates.some((candidate) => isAddressEqual(candidate, row.address))
      if (!known) candidates.push(row.address)
    }
    cursor = page.hasMore && page.cursor !== null ? page.cursor : undefined
  } while (cursor !== undefined)

  // The indexer only nominates: each holder's roles are read on chain, and they must add up to the counts.
  const held = yield* Effect.forEach(candidates, (account) => rolesOf(account), { concurrency: "unbounded" })
  const verified = Arr.reduce(held, BigInt(0), (total, roles) => total + (roles & roleBits))
  const expected = Arr.reduce(others, BigInt(0), (total, { extra, shift }) => total + (extra << shift))
  if (verified !== expected) {
    return yield* new IndexerError.IndexerError({
      reason: new IndexerError.IndexerBehind({
        indexer: reader.ens.config.indexer?.id,
        detail:
          `it does not list every account holding roles on ${options.name}; or transfer with \`delegates: "keep"\``
      }),
      ...context
    })
  }

  const { senderRoles, senderRoot } = yield* Effect.all({
    senderRoles: rolesOf(options.sender),
    senderRoot: rolesOf(options.sender, BigInt(0))
  }, { concurrency: "unbounded" })
  const revocable = ((senderRoles | senderRoot) >> BigInt(128)) & roleBits

  const revokes: Array<Plan.Call> = []
  let regenerations = 0
  let left = BigInt(0)
  for (const [index, account] of candidates.entries()) {
    const roles = (held[index] ?? BigInt(0)) & roleBits
    const revoked = roles & revocable
    left |= roles & ~revocable
    if (revoked === BigInt(0)) continue

    revokes.push({
      to: options.registry,
      data: encodeFunctionData({
        abi: Abis.v2.permissionedRegistry,
        functionName: "revokeRoles",
        args: [options.tokenId, revoked, account]
      }),
      value: BigInt(0)
    })
    if ((revoked & Roles.registryBitmaps.regeneration) !== BigInt(0)) regenerations += 1
  }

  return { retained: left, revokes, regenerations }
})
