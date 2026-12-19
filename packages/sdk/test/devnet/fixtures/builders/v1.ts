import * as Effect from "effect/Effect"
import { type Address, bytesToHex, type Hex, hexToBigInt, labelhash, namehash, zeroAddress, zeroHash } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"
import { packetToBytes } from "viem/ens"

import { accounts } from "../../accounts.ts"
import type * as Context from "../Context.ts"
import { labelId, secretFor } from "./names.ts"

/**
 * Registers `label.eth` on ENSv1 through a real controller: commit, wait out the commitment age on the chain clock,
 * then register paying the quoted price. Returns the registrar expiry.
 *
 * - `current`: ens-contracts v1.7.0, unwrapped. `reverseRecord` 1 sets the registrant's `addr.reverse`, 2 its
 *   `default.reverse`.
 * - `wrapped`: the 2023 NameWrapper controller, with owner-controlled `fuses`.
 * - `legacy`: the 2020 controller, unwrapped.
 *
 * @internal
 */
export const registerV1 = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly label: string
  readonly owner: PrivateKeyAccount
  readonly duration: bigint
  /** The current PublicResolver by default. */
  readonly resolver?: Address | undefined
  readonly controller?: "current" | "wrapped" | "legacy" | undefined
  readonly fuses?: number | undefined
  readonly reverseRecord?: number | undefined
}) {
  const { label, owner, duration } = options
  const name = `${label}.eth`
  const secret = secretFor(name)
  const resolver = options.resolver ?? c.v1.publicResolver.address
  const account = { account: owner }

  switch (options.controller ?? "current") {
    case "current": {
      const controller = c.v1.ethRegistrarController
      const registration = {
        label,
        owner: owner.address,
        duration,
        secret,
        resolver,
        data: [],
        reverseRecord: options.reverseRecord ?? 0,
        referrer: zeroHash
      }

      const commitment = yield* c.read(controller, "makeCommitment", [registration])
      yield* c.call(controller, "commit", [commitment], account)
      yield* c.clock.advance("61 seconds")
      const price = yield* c.read(controller, "rentPrice", [label, duration])
      yield* c.call(controller, "register", [registration], { ...account, value: price.base + price.premium })
      break
    }
    case "wrapped": {
      const controller = c.v1.wrappedEthRegistrarController
      const args = [label, owner.address, duration, secret, resolver, [], false, options.fuses ?? 0] as const

      const commitment = yield* c.read(controller, "makeCommitment", args)
      yield* c.call(controller, "commit", [commitment], account)
      yield* c.clock.advance("61 seconds")
      const price = yield* c.read(controller, "rentPrice", [label, duration])
      yield* c.call(controller, "register", args, { ...account, value: price.base + price.premium })
      break
    }
    case "legacy": {
      const controller = c.v1.legacyEthRegistrarController
      const args = [label, owner.address, secret, resolver, owner.address] as const

      const commitment = (yield* c.read(controller, "makeCommitmentWithConfig", args)) as Hex
      yield* c.call(controller, "commit", [commitment], account)
      yield* c.clock.advance("61 seconds")
      // The 2020 controller reads only the first word of today's (base, premium) price, so it is paid double.
      const price = (yield* c.read(controller, "rentPrice", [label, duration])) as bigint
      yield* c.call(
        controller,
        "registerWithConfig",
        [label, owner.address, duration, secret, resolver, owner.address],
        { ...account, value: price * 2n }
      )
      break
    }
  }

  const expiry = yield* c.read(c.v1.baseRegistrar, "nameExpires", [labelId(label)])

  return { name, node: namehash(name), resolver, expiry }
})

/**
 * An unwrapped registry subname, created by the parent's registry owner.
 *
 * @internal
 */
export const v1Subname = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly parent: string
  readonly label: string
  readonly parentOwner: PrivateKeyAccount
  readonly owner: Address
  readonly resolver?: Address | undefined
}) {
  const resolver = options.resolver ?? c.v1.publicResolver.address
  const name = `${options.label}.${options.parent}`

  yield* c.call(
    c.v1.registry,
    "setSubnodeRecord",
    [namehash(options.parent), labelhash(options.label), options.owner, resolver, 0n],
    { account: options.parentOwner }
  )

  return { name, node: namehash(name), resolver }
})

/**
 * A wrapped subname, created through the NameWrapper by the wrapped parent's owner.
 *
 * @internal
 */
export const wrappedSubname = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly parent: string
  readonly label: string
  readonly parentOwner: PrivateKeyAccount
  readonly owner: Address
  readonly fuses: number
  readonly expiry: bigint
  readonly resolver?: Address | undefined
}) {
  const resolver = options.resolver ?? c.v1.publicResolver.address
  const name = `${options.label}.${options.parent}`

  yield* c.call(
    c.v1.nameWrapper,
    "setSubnodeRecord",
    [namehash(options.parent), options.label, options.owner, resolver, 0n, options.fuses, options.expiry],
    { account: options.parentOwner }
  )

  return { name, node: namehash(name), resolver }
})

/**
 * Wraps a name outside `.eth` whose registry owner approves the NameWrapper.
 *
 * @internal
 */
export const wrapName = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly name: string
  readonly owner: PrivateKeyAccount
}) {
  const account = { account: options.owner }

  yield* c.call(c.v1.registry, "setApprovalForAll", [c.v1.nameWrapper.address, true], account)
  yield* c.call(
    c.v1.nameWrapper,
    "wrap",
    [bytesToHex(packetToBytes(options.name)), options.owner.address, c.v1.publicResolver.address],
    account
  )
})

/**
 * A name on the registry ENS replaced in 2020, under the `test` TLD there. The current registry has no `test`, so
 * reads fall back to the old one. The owner holds the old root.
 *
 * @internal
 */
export const oldRegistryName = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly label: string
  readonly owner: PrivateKeyAccount
  readonly resolver: Address
}) {
  const registry = c.v1.legacy.registry
  const name = `${options.label}.test`

  const testOwner = yield* c.read(registry, "owner", [namehash("test")])
  if (testOwner === zeroAddress) {
    yield* c.call(registry, "setSubnodeOwner", [zeroHash, labelhash("test"), accounts.owner.address])
  }
  yield* c.call(registry, "setSubnodeOwner", [namehash("test"), labelhash(options.label), options.owner.address])
  yield* c.call(registry, "setResolver", [namehash(name), options.resolver], { account: options.owner })

  return { name, node: namehash(name) }
})

/**
 * A registry subname created by label hash only, for labels that cannot be written as text: containing `.`, a
 * literal `[hex]`, invalid UTF-8, or unknown. `name` uses the `[labelhash]` form.
 *
 * @internal
 */
export const hashedSubname = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly parent: string
  readonly labelhash: Hex
  readonly parentOwner: PrivateKeyAccount
  readonly owner: Address
}) {
  const name = `[${options.labelhash.slice(2)}].${options.parent}`

  yield* c.call(
    c.v1.registry,
    "setSubnodeOwner",
    [namehash(options.parent), options.labelhash, options.owner],
    { account: options.parentOwner }
  )

  return { name, node: namehash(name) }
})

/**
 * The NameWrapper's owner, fuses and expiry of `name`.
 *
 * @internal
 */
export const wrapperData = Effect.fnUntraced(function*(c: Context.Context, name: string) {
  const [owner, fuses, expiry] = yield* c.read(c.v1.nameWrapper, "getData", [hexToBigInt(namehash(name))])

  return { owner, fuses, expiry }
})
