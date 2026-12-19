import { Abis } from "@ensforge/contracts"
import * as Effect from "effect/Effect"
import { type Abi, type Address, namehash } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"

import { accounts } from "../../accounts.ts"
import type { Facts, L2Fixture, Tags } from "../Fixture.ts"
import type { L2Context } from "../L2Context.ts"
import type * as Verbs from "../Verbs.ts"
import { labelId } from "./names.ts"

/**
 * The records every live L2 fixture name gets: its owner's ETH address and a URL.
 *
 * @internal
 */
export const l2Records = (name: string, owner: Address) => ({ eth: owner, url: `https://ensforge.com/${name}` })

/**
 * A name on an L2 chain. `register` creates it after the launch and returns its facts, `name` and `owner` among them;
 * the check reads its owner back with `owner` and expects `expectedOwner`, the registered owner by default.
 *
 * @internal
 */
export const l2Name = (options: {
  readonly id: string
  readonly chain: L2Fixture["chain"]
  readonly cases: ReadonlyArray<string>
  readonly tags: Tags
  readonly register: (c: L2Context) => Effect.Effect<Facts, Verbs.Error>
  readonly owner: (c: L2Context, facts: Facts) => Effect.Effect<Address, Verbs.Error>
  readonly expectedOwner?: ((facts: Facts) => Address) | undefined
}): L2Fixture => ({
  id: options.id,
  chain: options.chain,
  cases: options.cases,
  tags: { kind: "l2-name", ...options.tags },
  postlaunch: options.register,
  check: Effect.fnUntraced(function*(c, facts) {
    const owner = yield* options.owner(c, facts)

    yield* c.expect("owner", owner, options.expectedOwner?.(facts) ?? facts["owner"])
  })
})

/**
 * Writes `name`'s ETH address and `url` text on `resolver` as `owner`. Every L2 family's resolver takes ENS's standard
 * setters.
 *
 * @internal
 */
export const setL2Records = Effect.fnUntraced(function*(c: L2Context, options: {
  readonly resolver: Address
  readonly name: string
  readonly owner: PrivateKeyAccount
}) {
  const resolver = { address: options.resolver, abi: Abis.v1.publicResolver }
  const node = namehash(options.name)
  const records = l2Records(options.name, options.owner.address)

  yield* c.call(resolver, "setText", [node, "url", records.url], { account: options.owner })
  yield* c.call(resolver, "setAddr", [node, records.eth], { account: options.owner })
})

/**
 * Registers `label.base.eth` through the BaseRegistrar with `resolver`, returning its expiry. The owner is its
 * controller.
 *
 * @internal
 */
export const registerBasename = Effect.fnUntraced(function*(c: L2Context, options: {
  readonly label: string
  readonly owner: Address
  readonly duration: bigint
  readonly resolver: Address
}) {
  const { baseRegistrar } = yield* c.family("basenames")

  yield* c.call(baseRegistrar, "registerWithRecord", [
    labelId(options.label),
    options.owner,
    options.duration,
    options.resolver,
    0n
  ])

  return yield* c.read(baseRegistrar, "nameExpires", [labelId(options.label)])
})

/**
 * Registers and wraps `label.linea.eth` through Linea's NameWrapper with its public resolver, burning `fuses`,
 * returning its expiry. The owner is its controller.
 *
 * @internal
 */
export const registerLineaName = Effect.fnUntraced(function*(c: L2Context, options: {
  readonly label: string
  readonly owner: Address
  readonly duration: bigint
  readonly fuses?: number | undefined
}) {
  const linea = yield* c.family("linea")

  yield* c.call(linea.nameWrapper as { readonly address: Address; readonly abi: Abi }, "registerAndWrap", [
    options.label,
    options.owner,
    options.duration,
    linea.resolver.address,
    options.fuses ?? 0
  ])

  return yield* c.read({ address: linea.baseRegistrar.address, abi: Abis.v1.baseRegistrar }, "nameExpires", [
    labelId(options.label)
  ])
})

/**
 * A Durin registry for `parent`, deployed through the factory and administered by `admin`.
 *
 * @internal
 */
export const durinRegistry = Effect.fnUntraced(function*(c: L2Context, options: {
  readonly parent: string
  readonly admin: Address
}) {
  const { factory } = yield* c.family("durin")
  const args = [options.parent, "DURIN", "https://ensforge.invalid/durin/", options.admin]

  // The factory's next clone, as the transaction creates it.
  const { result } = yield* c.cheat((client) =>
    client.simulateContract({
      address: factory.address,
      abi: factory.abi,
      functionName: "deployRegistry",
      args,
      account: accounts.owner
    })
  )
  yield* c.call(factory as { readonly address: Address; readonly abi: Abi }, "deployRegistry", args)

  return result as Address
})

/**
 * A Namespace registry for `parent`, recorded in the chain's NodeRegistryResolver as Namespace's controller does. Its
 * token for `parent` goes to `owner`, and the owner registers in it.
 *
 * @internal
 */
export const namespaceRegistry = Effect.fnUntraced(function*(c: L2Context, options: {
  readonly parent: string
  readonly owner: Address
}) {
  const { emitter, nodeRegistryResolver } = yield* c.family("namespace")

  // Its constructor makes `msg.sender` the owner, who hands it to `accounts.owner`.
  const registry = yield* c.deploy({
    name: "namespace/EnsNameRegistry",
    abi: Abis.namespace.ensNameRegistry,
    args: [{
      parentControlType: 1,
      expirableType: 1,
      tokenName: options.parent,
      tokenSymbol: "NS",
      metadataUri: "https://ensforge.invalid/namespace/",
      tokenOwner: options.owner,
      namehash: namehash(options.parent),
      emitter: emitter.address
    }],
    salt: "none"
  })
  yield* c.call(registry, "setController", [accounts.owner.address, true], { account: c.deployer })
  yield* c.call(registry, "transferOwnership", [accounts.owner.address], { account: c.deployer })
  yield* c.call(emitter as { readonly address: Address; readonly abi: Abi }, "setApprovedEmitter", [
    registry.address,
    true
  ])
  yield* c.call(nodeRegistryResolver, "setNodeRegistry", [namehash(options.parent), registry.address])

  return registry
})

/**
 * Registers `label.<parent>` in `parent`'s Namespace registry for `duration` seconds, returning the name and its
 * expiry. This registry generation adds the duration to `block.timestamp`.
 *
 * @internal
 */
export const registerNamespaceName = Effect.fnUntraced(function*(c: L2Context, options: {
  readonly registry: Address
  readonly parent: string
  readonly label: string
  readonly owner: Address
  readonly duration: bigint
}) {
  const { nodeRegistryResolver } = yield* c.family("namespace")
  const registry = { address: options.registry, abi: Abis.namespace.ensNameRegistry }
  const name = `${options.label}.${options.parent}`

  yield* c.call(registry, "register", [options.label, options.owner, options.duration])
  // NamePublicResolver authorises record writes through the node's registry.
  yield* c.call(nodeRegistryResolver, "setNodeRegistry", [namehash(name), options.registry])
  const expiry = yield* c.read(registry, "expiries", [namehash(name)])

  return { name, expiry }
})
