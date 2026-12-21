import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, type Hex, namehash } from "viem"

import * as Accounts from "../../Accounts.ts"
import type { Tags } from "../../Fixtures.ts"
import { l2Chains } from "../l2Chains.ts"
import { resolutionTypes, routes } from "../modules/l2Families.ts"
import { registerV1 } from "./builders/v1.ts"
import type * as Context from "./Context.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

/**
 * An ENSv1 `.eth` name an L2 namespace hangs off, as on mainnet: registered by alice before the launch, then pointed at
 * its family's Ethereum resolver, whose per-name setup `configure` does as alice.
 */
const parent = (options: {
  readonly id: string
  readonly label: string
  readonly cases: ReadonlyArray<string>
  readonly tags: Tags
  readonly resolver: (families: Context.Families) => Address
  readonly configure?: (c: Context.Context, node: Hex, families: Context.Families) => Effect.Effect<void, Context.Error>
}): Fixture => ({
  id: options.id,
  cases: options.cases,
  tags: { kind: "l2-parent", ...options.tags },
  namespaces: true,
  prelaunch: Effect.fnUntraced(function*(c) {
    yield* registerV1(c, { label: options.label, owner: Accounts.alice, duration: durations.active })

    return { name: `${options.label}.eth`, owner: Accounts.alice.address }
  }),
  postlaunch: Effect.fnUntraced(function*(c) {
    const families = yield* c.families
    const node = namehash(`${options.label}.eth`)
    const resolver = options.resolver(families)

    yield* c.call(c.v1.registry, "setResolver", [node, resolver], { account: Accounts.alice })
    if (options.configure !== undefined) yield* options.configure(c, node, families)

    return { resolver }
  }),
  check: Effect.fnUntraced(function*(c, facts) {
    const resolver = yield* c.read(c.v1.registry, "resolver", [namehash(String(facts["name"]))])

    yield* c.expect("resolver", resolver, facts["resolver"])
  })
})

/** A Namespace parent on an older hybrid resolver, resolving its subnames from `resolutionType`. */
const hybridParent = (options: {
  readonly id: string
  readonly label: string
  readonly cases: ReadonlyArray<string>
  readonly hybrid: "current" | "previous"
  readonly resolutionType: bigint
  readonly chain: string
}): Fixture =>
  parent({
    id: options.id,
    label: options.label,
    cases: options.cases,
    tags: { namespace: "namespace", chain: options.chain, resolver: options.hybrid },
    resolver: (families) => families.namespace[options.hybrid].address,
    configure: (c, node, families) =>
      c.call(families.namespace[options.hybrid], "setResolutionType", [node, options.resolutionType], {
        account: Accounts.alice
      })
  })

// `setNameRoute` also takes the DNS-encoded name, an overload viem cannot tell from this one by its arguments.
const setNameRoute = Abis.namespace.hybridResolverV2.filter((item) =>
  item.type === "function" && item.name === "setNameRoute" && item.inputs[0]?.type === "bytes32"
)

/**
 * The parents of every L2 namespace family. Durin's L2 registry is set where it is served.
 */
export const namespaceParents: ReadonlyArray<Fixture> = [
  parent({
    id: "namespaces.parent.basenames",
    label: "base",
    cases: ["N01", "N02", "N03", "N04", "N05"],
    tags: { namespace: "basenames", chain: String(l2Chains.base) },
    resolver: (families) => families.basenames.address
  }),
  parent({
    id: "namespaces.parent.linea",
    label: "linea",
    cases: ["N06", "N07", "N08"],
    tags: { namespace: "linea", chain: String(l2Chains.linea) },
    resolver: (families) => families.linea.address
  }),
  parent({
    id: "namespaces.parent.celonames",
    label: "celo",
    cases: ["N09", "N10"],
    tags: { namespace: "celonames", chain: String(l2Chains.celo) },
    resolver: (families) => families.celonames.address
  }),
  parent({
    id: "namespaces.parent.durin",
    label: "durin-names",
    cases: ["N11", "N12"],
    tags: { namespace: "durin", chain: String(l2Chains.base) },
    resolver: (families) => families.durin.address
  }),
  hybridParent({
    id: "namespaces.parent.namespace.base",
    label: "ns-base",
    cases: ["N13", "N17"],
    hybrid: "current",
    resolutionType: resolutionTypes.base,
    chain: String(l2Chains.base)
  }),
  hybridParent({
    id: "namespaces.parent.namespace.optimism",
    label: "ns-op",
    cases: ["N14"],
    hybrid: "current",
    resolutionType: resolutionTypes.optimism,
    chain: String(l2Chains.optimism)
  }),
  hybridParent({
    id: "namespaces.parent.namespace.previous",
    label: "ns-previous",
    cases: ["N13"],
    hybrid: "previous",
    resolutionType: resolutionTypes.base,
    chain: String(l2Chains.base)
  }),
  hybridParent({
    id: "namespaces.parent.namespace.offchain",
    label: "ns-offchain",
    cases: ["N16"],
    hybrid: "current",
    resolutionType: resolutionTypes.offchain,
    chain: "offchain"
  }),
  parent({
    id: "namespaces.parent.namespace.v2",
    label: "ns-v2",
    cases: ["N15"],
    tags: { namespace: "namespace", chain: String(l2Chains.base), resolver: "v2" },
    resolver: (families) => families.namespace.v2.address,
    configure: (c, node, families) =>
      c.call({ address: families.namespace.v2.address, abi: setNameRoute }, "setNameRoute", [node, routes.base], {
        account: Accounts.alice
      })
  })
]
