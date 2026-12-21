import { Abis, Roles } from "@ensforge/contracts"
import { Name } from "@ensforge/sdk"
import * as Effect from "effect/Effect"
import {
  type Address,
  decodeFunctionResult,
  encodeFunctionData,
  getAddress,
  type Hex,
  hexToBigInt,
  isAddressEqual,
  namehash,
  zeroAddress
} from "viem"

import { type Model, type Primary, type V1Name, type V2Name, withV1, withV2 } from "./model.ts"
import type { L1, World } from "./world.ts"

const nonZero = (address: Address): Address | null => isAddressEqual(address, zeroAddress) ? null : address

/**
 * An ENSv2 `.eth` entry as the ETH registry stores it: `owner` is `null` once nobody holds it, expired or never
 * registered.
 *
 * @internal
 */
export const readV2 = Effect.fnUntraced(function*(l1: L1, label: string) {
  const registry = { address: l1.ensV2.ethRegistry.address, abi: Abis.v2.permissionedRegistry } as const

  const [state, resolver] = yield* l1.use((client) =>
    Promise.all([
      client.readContract({ ...registry, functionName: "getState", args: [hexToBigInt(Name.labelhashUnsafe(label))] }),
      client.readContract({ ...registry, functionName: "getResolver", args: [label] })
    ])
  )

  return { owner: nonZero(state.latestOwner), expiry: state.expiry, resolver: nonZero(resolver) }
})

/**
 * An ENSv1 `.eth` name: registry owner, registrar token and NameWrapper data.
 *
 * @internal
 */
export const readV1 = Effect.fnUntraced(function*(l1: L1, name: string) {
  const node = namehash(name)

  const [manager, resolver, expiry, [holder, fuses]] = yield* l1.use((client) =>
    Promise.all([
      client.readContract({
        address: l1.ensV1.registry.address,
        abi: Abis.v1.ensRegistry,
        functionName: "owner",
        args: [node]
      }),
      client.readContract({
        address: l1.ensV1.registry.address,
        abi: Abis.v1.ensRegistry,
        functionName: "resolver",
        args: [node]
      }),
      client.readContract({
        address: l1.ensV1.baseRegistrar.address,
        abi: Abis.v1.baseRegistrar,
        functionName: "nameExpires",
        args: [Name.toTokenIdUnsafe(name)]
      }),
      client.readContract({
        address: l1.ensV1.nameWrapper.address,
        abi: Abis.v1.nameWrapper,
        functionName: "getData",
        args: [hexToBigInt(node)]
      })
    ])
  )
  // `ownerOf` reverts once the token expires.
  const registrant = yield* l1.use((client) =>
    client.readContract({
      address: l1.ensV1.baseRegistrar.address,
      abi: Abis.v1.baseRegistrar,
      functionName: "ownerOf",
      args: [Name.toTokenIdUnsafe(name)]
    })
  ).pipe(Effect.orElseSucceed(() => zeroAddress))
  const wrapped = isAddressEqual(manager, l1.ensV1.nameWrapper.address)

  return {
    wrapped,
    manager: wrapped ? holder : manager,
    registrant,
    resolver: nonZero(resolver),
    expiry,
    fuses: wrapped ? fuses : 0
  }
})

// Calls a resolver for `name`: through ENSIP-10 `resolve` first (ENSv2's PermissionedResolver answers only that way),
// then directly. `null` when neither answers.
const callResolver = Effect.fnUntraced(function*(l1: L1, resolver: Address | null, name: string, data: Hex) {
  if (resolver === null) return null

  const reply = yield* l1.use((client) =>
    client.readContract({
      address: resolver,
      abi: Abis.shared.extendedResolver,
      functionName: "resolve",
      args: [Name.dnsEncodeUnsafe(name), data]
    })
  ).pipe(
    Effect.catch(() => l1.use((client) => client.call({ to: resolver, data })).pipe(Effect.map((call) => call.data))),
    Effect.orElseSucceed(() => undefined)
  )

  return reply === undefined || reply === "0x" ? null : reply
})

/**
 * The `url` text record a resolver holds for `name`, read from the resolver itself.
 *
 * @internal
 */
export const readUrl = Effect.fnUntraced(function*(l1: L1, resolver: Address | null, name: string) {
  const call = { abi: Abis.shared.textResolver, functionName: "text" } as const
  const reply = yield* callResolver(l1, resolver, name, encodeFunctionData({ ...call, args: [namehash(name), "url"] }))
  const url = reply === null ? "" : decodeFunctionResult({ ...call, data: reply })

  return url === "" ? null : url
})

/**
 * The ETH address record a resolver holds for `name`.
 *
 * @internal
 */
export const readAddr = Effect.fnUntraced(function*(l1: L1, resolver: Address | null, name: string) {
  const call = { abi: Abis.shared.addrResolver, functionName: "addr" } as const
  const reply = yield* callResolver(l1, resolver, name, encodeFunctionData({ ...call, args: [namehash(name)] }))
  const addr = reply === null ? zeroAddress : decodeFunctionResult({ ...call, data: reply })

  return nonZero(getAddress(addr))
})

/**
 * The actors a PermissionedResolver lets set `url` on every name: its admins, and any account granted the record
 * resolver-wide (the seeded `records.v2.partial-roles` grant on bob's resolver). `null` for a resolver without roles.
 *
 * @internal
 */
export const readUrlWriters = Effect.fnUntraced(function*(world: World, resolver: Address | null) {
  if (resolver === null) return null

  const holds = yield* Effect.forEach(
    Object.values(world.actors),
    (actor) =>
      world.l1.use((client) =>
        client.readContract({
          address: resolver,
          abi: Abis.v2.permissionedResolver,
          functionName: "hasRoles",
          args: [Roles.resolverResource({ text: "url" }), Roles.resolver.setText, actor.address]
        })
      ).pipe(
        Effect.map((held) => held ? [actor.address] : []),
        Effect.orElseSucceed(() => null)
      )
  )
  if (holds.some((held) => held === null)) return null

  return holds.flatMap((held) => held ?? [])
})

const v1Entry = Effect.fnUntraced(function*(l1: L1, name: string, previous?: V1Name) {
  const state = yield* readV1(l1, name)

  return {
    ...state,
    ownResolver: previous?.ownResolver ?? state.resolver,
    url: yield* readUrl(l1, state.resolver, name),
    addr: yield* readAddr(l1, state.resolver, name),
    sub: previous?.sub ?? null,
    reservation: (yield* readV2(l1, Name.parseUnsafe(name).label)).expiry,
    migrated: previous?.migrated ?? false
  } satisfies V1Name
})

/**
 * An address's reverse records as the chain holds them (see `Primary`).
 *
 * @internal
 */
export const readPrimary = Effect.fnUntraced(function*(l1: L1, address: Address) {
  const node = namehash(`${address.slice(2).toLowerCase()}.addr.reverse`)

  const resolver = yield* l1.use((client) =>
    client.readContract({
      address: l1.ensV1.registry.address,
      abi: Abis.v1.ensRegistry,
      functionName: "resolver",
      args: [node]
    })
  )
  const eth = nonZero(resolver) === null ?
    null :
    yield* l1.use((client) =>
      client.readContract({ address: resolver, abi: Abis.v1.publicResolver, functionName: "name", args: [node] })
    ).pipe(Effect.orElseSucceed(() => ""))
  const fallback = yield* l1.use((client) =>
    client.readContract({
      address: l1.ensV1.defaultReverseRegistrar.address,
      abi: Abis.v1.defaultReverseRegistrar,
      functionName: "nameForAddr",
      args: [address]
    })
  )

  return { eth, fallback } satisfies Primary
})

/**
 * The model at the start of a sequence: the seeded ENSv1 names and the actors' reverse records.
 *
 * @internal
 */
export const initialModel = Effect.fnUntraced(function*(world: World) {
  const { l1 } = world
  const v1 = yield* Effect.forEach(world.v1Names, (name) => Effect.map(v1Entry(l1, name), (entry) => [name, entry]))
  const primary = yield* Effect.forEach(
    Object.values(world.actors),
    (actor) => Effect.map(readPrimary(l1, actor.address), (records) => [actor.address, records])
  )
  const block = yield* l1.use((client) => client.getBlock())

  return {
    now: block.timestamp,
    v2: {},
    v1: Object.fromEntries(v1),
    primary: Object.fromEntries(primary),
    operators: {}
  } satisfies Model
})

/**
 * Replaces an ENSv1 name's model with the chain's state, for outcomes the model leaves open.
 *
 * @internal
 */
export const resyncV1 = Effect.fnUntraced(function*(world: World, model: Model, name: string) {
  return withV1(model, name, yield* v1Entry(world.l1, name, model.v1[name]))
})

/**
 * Replaces an ENSv2 name's owner, expiry and resolver with the chain's state, keeping what the chain does not say
 * (delegates) and the records unless the resolver changed.
 *
 * @internal
 */
export const resyncV2 = Effect.fnUntraced(function*(
  world: World,
  model: Model,
  label: string,
  previous: Partial<V2Name> = {}
) {
  const name = `${label}.eth`
  const state = yield* readV2(world.l1, label)
  if (state.owner === null) return withV2(model, label, undefined)

  const ownResolver = previous.ownResolver ?? state.resolver

  return withV2(model, label, {
    owner: state.owner,
    expiry: state.expiry,
    resolver: state.resolver,
    ownResolver,
    urlWriters: previous.urlWriters !== undefined ? previous.urlWriters : yield* readUrlWriters(world, ownResolver),
    url: previous.url !== undefined ? previous.url : yield* readUrl(world.l1, ownResolver, name),
    addr: previous.addr !== undefined ? previous.addr : yield* readAddr(world.l1, ownResolver, name),
    delegates: previous.delegates ?? [],
    sub: previous.sub ?? null,
    subregistryAdmin: previous.subregistryAdmin ?? null
  })
})
