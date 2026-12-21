import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, hexToBigInt, labelhash, namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import type { Facts } from "../../Fixtures.ts"
import { l2Name, registerBasename, registerLineaName, setL2Records } from "./builders/l2.ts"
import { durations } from "./durations.ts"
import type { L2Fixture } from "./Fixture.ts"
import type { L2Context } from "./L2Context.ts"

// The registry keeps the owner after expiry; the registrar's `ownerOf` is the one that stops.
const basenameOwner = Effect.fnUntraced(function*(c: L2Context, facts: Facts) {
  const { registry } = yield* c.family("basenames")

  return yield* c.read(registry, "owner", [namehash(String(facts["name"]))])
})

const basename = (options: {
  readonly id: string
  readonly label: string
  readonly cases: ReadonlyArray<string>
  readonly state: string
  readonly duration: bigint
  readonly legacyResolver?: true
}): L2Fixture =>
  l2Name({
    id: options.id,
    chain: "base",
    cases: options.cases,
    tags: {
      namespace: "basenames",
      state: options.state,
      ...(options.legacyResolver === true ? { resolver: "legacy" } : {})
    },
    register: Effect.fnUntraced(function*(c) {
      const basenames = yield* c.family("basenames")
      const name = `${options.label}.base.eth`
      const owner = Accounts.alice
      const resolver = (options.legacyResolver === true ? basenames.legacyResolver : basenames.resolver).address

      const expiry = yield* registerBasename(c, {
        label: options.label,
        owner: owner.address,
        duration: options.duration,
        resolver
      })
      yield* setL2Records(c, { resolver, name, owner })

      return { name, owner: owner.address, resolver, expiry }
    }),
    owner: basenameOwner
  })

const lineaOwner = Effect.fnUntraced(function*(c: L2Context, facts: Facts) {
  const { nameWrapper } = yield* c.family("linea")
  const [owner] = yield* c.read(
    { address: nameWrapper.address, abi: Abis.v1.nameWrapper },
    "getData",
    [hexToBigInt(namehash(String(facts["name"])))]
  )

  return owner
})

const lineaName = (options: {
  readonly id: string
  readonly label: string
  readonly cases: ReadonlyArray<string>
  readonly state: string
  readonly duration: bigint
  readonly fuses?: number
  /** Past grace the NameWrapper reports no holder for an expired `.eth`-style name. */
  readonly expired?: true
}): L2Fixture =>
  l2Name({
    id: options.id,
    chain: "linea",
    cases: options.cases,
    tags: { namespace: "linea", state: options.state },
    register: Effect.fnUntraced(function*(c) {
      const linea = yield* c.family("linea")
      const name = `${options.label}.linea.eth`
      const owner = Accounts.alice

      const expiry = yield* registerLineaName(c, {
        label: options.label,
        owner: owner.address,
        duration: options.duration,
        fuses: options.fuses
      })
      yield* setL2Records(c, { resolver: linea.resolver.address, name, owner })

      return { name, owner: owner.address, resolver: linea.resolver.address, expiry }
    }),
    owner: lineaOwner,
    expectedOwner: options.expired === true ? () => zeroAddress : undefined
  })

/**
 * Names on Basenames and Linea Names, the ENS registry forks, in every state ensforge reads differently.
 */
export const namespaceNames: ReadonlyArray<L2Fixture> = [
  basename({
    id: "namespaces.basenames.active",
    label: "alice",
    cases: ["N01"],
    state: "active",
    duration: durations.active
  }),
  basename({
    id: "namespaces.basenames.grace",
    label: "grace",
    cases: ["N02"],
    state: "grace",
    duration: durations.v1Grace
  }),
  basename({
    id: "namespaces.basenames.expired",
    label: "expired",
    cases: ["N03"],
    state: "expired",
    duration: durations.expired
  }),
  basename({
    id: "namespaces.basenames.legacy",
    label: "legacy",
    cases: ["N05"],
    state: "active",
    duration: durations.active,
    legacyResolver: true
  }),
  l2Name({
    id: "namespaces.basenames.subname",
    chain: "base",
    cases: ["N04"],
    tags: { namespace: "basenames", state: "subname" },
    register: Effect.fnUntraced(function*(c) {
      const basenames = yield* c.family("basenames")
      const name = "sub.subparent.base.eth"
      const resolver: Address = basenames.resolver.address

      yield* registerBasename(c, {
        label: "subparent",
        owner: Accounts.alice.address,
        duration: durations.active,
        resolver
      })
      yield* c.call(
        basenames.registry,
        "setSubnodeRecord",
        [namehash("subparent.base.eth"), labelhash("sub"), Accounts.bob.address, resolver, BigInt("0")],
        { account: Accounts.alice }
      )
      yield* setL2Records(c, { resolver, name, owner: Accounts.bob })

      return { name, owner: Accounts.bob.address, resolver }
    }),
    owner: basenameOwner
  }),

  lineaName({
    id: "namespaces.linea.active",
    label: "alice",
    cases: ["N06"],
    state: "active",
    duration: durations.active
  }),
  lineaName({
    id: "namespaces.linea.locked",
    label: "locked",
    cases: ["N24"],
    state: "locked",
    duration: durations.active,
    // CANNOT_UNWRAP (1) and CANNOT_SET_RESOLVER (8).
    fuses: 9
  }),
  lineaName({
    id: "namespaces.linea.grace",
    label: "grace",
    cases: ["N07"],
    state: "grace",
    duration: durations.v1Grace
  }),
  lineaName({
    id: "namespaces.linea.expired",
    label: "expired",
    cases: ["N07"],
    state: "expired",
    duration: durations.expired,
    expired: true
  }),
  l2Name({
    id: "namespaces.linea.subname",
    chain: "linea",
    cases: ["N08"],
    tags: { namespace: "linea", state: "subname" },
    register: Effect.fnUntraced(function*(c) {
      const linea = yield* c.family("linea")
      const name = "sub.subparent.linea.eth"

      yield* registerLineaName(c, { label: "subparent", owner: Accounts.alice.address, duration: durations.active })
      yield* c.call(
        { address: linea.nameWrapper.address, abi: Abis.v1.nameWrapper },
        "setSubnodeRecord",
        [
          namehash("subparent.linea.eth"),
          "sub",
          Accounts.bob.address,
          linea.resolver.address,
          BigInt("0"),
          0,
          BigInt("0")
        ],
        { account: Accounts.alice }
      )
      yield* setL2Records(c, { resolver: linea.resolver.address, name, owner: Accounts.bob })

      return { name, owner: Accounts.bob.address, resolver: linea.resolver.address }
    }),
    owner: lineaOwner
  })
]
