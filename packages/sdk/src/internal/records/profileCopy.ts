import * as Abis from "@ensforge/contracts/Abis"
import * as InterfaceIds from "@ensforge/contracts/InterfaceIds"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import type { Address } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Records from "../../Records.ts"
import type { Parts } from "../name/parts.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { readRecordCopy, type RecordSelection } from "./copy.ts"
import { recordInventory } from "./inventory.ts"

/**
 * What copying a name's profile off its resolver carries over, and what it cannot.
 *
 * @internal
 */
export interface ProfileCopy {
  /** The records the copy writes, as `Records.set` takes them. */
  readonly records: Records.Changes
  /**
   * Keys that stay behind, in the indexer's spelling: records the resolver serves only off-chain or holds in bytes no
   * codec decodes or writes back, public keys, and keys of kinds ensforge does not know.
   */
  readonly notCopied: ReadonlyArray<string>
  /** An indexer listed the name's record keys. Without one, only `commonSelection` is read. */
  readonly listed: boolean
  /** The indexer listed every key. */
  readonly complete: boolean
}

/**
 * What a copy reads when no indexer lists a name's record keys: the ENSIP-5 global keys, the ENSIP-18 profile keys and
 * the common service keys; Bitcoin, Litecoin, Dogecoin, Solana, then the ETH address, common EVM chains (ENSIP-11) and
 * the default EVM address.
 *
 * @internal
 */
export const commonSelection: RecordSelection = {
  texts: [
    "avatar",
    "header",
    "display",
    "description",
    "email",
    "url",
    "location",
    "keywords",
    "notice",
    "phone",
    "name",
    "timezone",
    "pgp",
    "com.twitter",
    "com.x",
    "com.github",
    "com.discord",
    "com.reddit",
    "com.linkedin",
    "com.youtube",
    "org.telegram",
    "xyz.farcaster",
    "io.keybase",
    "org.matrix"
  ],
  coinTypes: [
    BigInt(60),
    BigInt(0),
    BigInt(2),
    BigInt(3),
    BigInt(501),
    ...Arr.map([10, 137, 324, 8453, 42161, 59144, 534352], (chainId) => BigInt(0x80000000 + chainId)),
    BigInt(0x80000000)
  ],
  contentHash: true,
  abi: false,
  interfaces: [],
  data: [],
  nameRecord: false,
  probe: true
}

/**
 * Reads the profile `resolver` holds for a name, to write it on another resolver: the keys the indexer lists (or
 * `commonSelection` without one), each value read from the resolver itself, never through a CCIP-Read gateway.
 *
 * EVM coins that only answer with the default EVM address are left out, as `to` answers them the same way. A `to` without
 * that fallback gets each address written out.
 *
 * @internal
 */
export const profileCopy = Effect.fnUntraced(function*(
  reader: Reader,
  resolver: Address,
  parts: Parts,
  to?: Address
): Effect.fn.Return<ProfileCopy, EnsforgeError.EnsforgeError> {
  const inventory = yield* recordInventory(reader, parts.name)
  // Resolvers got `hasAddr` with the fallback; a PermissionedResolver has both and declares only itself.
  const fallbacks = to === undefined ? [true] : yield* Effect.forEach(
    [InterfaceIds.resolverProfiles.hasAddress, InterfaceIds.resolver.permissionedResolver],
    (interfaceId) =>
      readContractOrUndefined(reader, {
        address: to,
        abi: Abis.shared.erc165,
        functionName: "supportsInterface",
        args: [interfaceId]
      }).pipe(Effect.map((supported) => supported === true), Effect.orElseSucceed(() => false)),
    { concurrency: "unbounded" }
  )
  const copy = yield* readRecordCopy(
    reader,
    resolver,
    parts,
    { ...(inventory?.selection ?? commonSelection), probe: true, inheritDefault: fallbacks.includes(true) }
  )

  return {
    records: copy.changes,
    // Without an inventory a common key the resolver has no profile for is simply not set.
    notCopied: Arr.dedupe(
      inventory === null
        ? copy.held
        : [...inventory.skipped, ...copy.unreadable]
    ),
    listed: inventory !== null,
    complete: inventory !== null && inventory.complete
  }
})
