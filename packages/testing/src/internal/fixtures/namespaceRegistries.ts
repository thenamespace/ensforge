import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { hexToBigInt, namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress, type Facts } from "../../Fixtures.ts"
import { durinRegistry, l2Name, namespaceRegistry, registerNamespaceName, setL2Records } from "./builders/l2.ts"
import { durations } from "./durations.ts"
import type { L2Fixture } from "./Fixture.ts"
import type { L2Context } from "./L2Context.ts"

// Celonames and Namespace have no grace: an expired name has no owner.
const ownerUnlessExpired = (facts: Facts) => facts["state"] === "expired" ? zeroAddress : factAddress(facts, "owner")

const celoName = (options: {
  readonly id: string
  readonly label: string
  readonly cases: ReadonlyArray<string>
  readonly state: string
  readonly duration: bigint
}): L2Fixture =>
  l2Name({
    id: options.id,
    chain: "celo",
    cases: options.cases,
    tags: { namespace: "celonames", state: options.state },
    register: Effect.fnUntraced(function*(c) {
      const { registry } = yield* c.family("celonames")
      const name = `${options.label}.celo.eth`
      const owner = Accounts.alice
      const expiry = (yield* c.clock.now) + options.duration

      yield* c.call(registry, "createSubnode", [options.label, expiry, owner.address, []])
      yield* setL2Records(c, { resolver: registry.address, name, owner })

      return { name, owner: owner.address, resolver: registry.address, expiry, state: options.state }
    }),
    owner: Effect.fnUntraced(function*(c, facts) {
      const { registry } = yield* c.family("celonames")

      return yield* c.read(registry, "ownerOf", [hexToBigInt(namehash(String(facts["name"])))])
    }),
    expectedOwner: ownerUnlessExpired
  })

// Each parent's registry, deployed by the first name under it.
const parentRegistry = Effect.fnUntraced(function*(c: L2Context, parent: string) {
  const { nodeRegistryResolver } = yield* c.family("namespace")
  const found = yield* c.read(nodeRegistryResolver, "nodeRegistries", [namehash(parent)])
  if (found !== zeroAddress) return found

  const registry = yield* namespaceRegistry(c, { parent, owner: Accounts.alice.address })

  return registry.address
})

const namespaceName = (options: {
  readonly id: string
  readonly chain: "base" | "optimism"
  readonly parent: string
  readonly label: string
  readonly cases: ReadonlyArray<string>
  readonly state: string
  readonly duration: bigint
}): L2Fixture =>
  l2Name({
    id: options.id,
    chain: options.chain,
    cases: options.cases,
    tags: { namespace: "namespace", parent: options.parent, state: options.state },
    register: Effect.fnUntraced(function*(c) {
      const { publicResolver } = yield* c.family("namespace")
      const owner = Accounts.alice
      const registry = yield* parentRegistry(c, options.parent)

      const { name, expiry } = yield* registerNamespaceName(c, {
        registry,
        parent: options.parent,
        label: options.label,
        owner: owner.address,
        duration: options.duration
      })
      yield* setL2Records(c, { resolver: publicResolver.address, name, owner })

      return { name, owner: owner.address, resolver: publicResolver.address, registry, expiry, state: options.state }
    }),
    owner: (c, facts) =>
      c.read({ address: factAddress(facts, "registry"), abi: Abis.namespace.ensNameRegistry }, "ownerOf", [
        hexToBigInt(namehash(String(facts["name"])))
      ]),
    expectedOwner: ownerUnlessExpired
  })

/**
 * Names on Celonames, Durin and Namespace, whose registries are also their resolvers or name them, in every state
 * ensforge reads differently.
 */
export const namespaceRegistries: ReadonlyArray<L2Fixture> = [
  celoName({
    id: "namespaces.celonames.active",
    label: "alice",
    cases: ["N09"],
    state: "active",
    duration: durations.active
  }),
  celoName({
    id: "namespaces.celonames.expired",
    label: "expired",
    cases: ["N10"],
    state: "expired",
    duration: durations.expired
  }),

  l2Name({
    id: "namespaces.durin.active",
    chain: "base",
    cases: ["N11", "N12"],
    tags: { namespace: "durin", state: "active" },
    register: Effect.fnUntraced(function*(c) {
      const owner = Accounts.alice
      const registry = yield* durinRegistry(c, { parent: "durin-names.eth", admin: owner.address })
      const name = "alice.durin-names.eth"

      yield* c.call(
        { address: registry, abi: Abis.durin.l2Registry },
        "createSubnode",
        [namehash("durin-names.eth"), "alice", owner.address, []],
        { account: owner }
      )
      yield* setL2Records(c, { resolver: registry, name, owner })

      return { name, owner: owner.address, resolver: registry, registry }
    }),
    owner: (c, facts) =>
      c.read({ address: factAddress(facts, "registry"), abi: Abis.durin.l2Registry }, "owner", [
        namehash(String(facts["name"]))
      ])
  }),

  namespaceName({
    id: "namespaces.namespace.base.active",
    chain: "base",
    parent: "ns-base.eth",
    label: "alice",
    cases: ["N13"],
    state: "active",
    duration: durations.active
  }),
  namespaceName({
    id: "namespaces.namespace.base.expired",
    chain: "base",
    parent: "ns-base.eth",
    label: "expired",
    cases: ["N17"],
    state: "expired",
    duration: durations.expired
  }),
  namespaceName({
    id: "namespaces.namespace.previous.active",
    chain: "base",
    parent: "ns-previous.eth",
    label: "alice",
    cases: ["N13"],
    state: "active",
    duration: durations.active
  }),
  namespaceName({
    id: "namespaces.namespace.v2.active",
    chain: "base",
    parent: "ns-v2.eth",
    label: "alice",
    cases: ["N15"],
    state: "active",
    duration: durations.active
  }),
  namespaceName({
    id: "namespaces.namespace.optimism.active",
    chain: "optimism",
    parent: "ns-op.eth",
    label: "alice",
    cases: ["N14"],
    state: "active",
    duration: durations.active
  })
]
