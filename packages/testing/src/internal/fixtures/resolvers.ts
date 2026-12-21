import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import {
  type Abi,
  type Address,
  encodeAbiParameters,
  encodeErrorResult,
  encodeFunctionData,
  type Hex,
  labelhash,
  namehash,
  toFunctionSelector,
  zeroAddress,
  zeroHash
} from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import { setV1Records } from "./builders/records.ts"
import { registerV1, v1Subname } from "./builders/v1.ts"
import { registerV2 } from "./builders/v2.ts"
import type * as Context from "./Context.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"
import { coins } from "./values.ts"

const addrCall = (name: string): Hex =>
  encodeFunctionData({ abi: Abis.shared.addrResolver, functionName: "addr", args: [namehash(name)] })

const addressAnswer = (address: Address): Hex => encodeAbiParameters([{ type: "address" }], [address])

/** A v1 name whose resolver `resolver` picks or deploys before the name is registered. */
const bound = (
  id: string,
  label: string,
  cases: ReadonlyArray<string>,
  behaviour: string,
  resolver: (c: Context.Context, name: string) => Effect.Effect<Address, Context.Error>
): Fixture => ({
  id,
  cases,
  tags: { kind: "v1-unwrapped", resolver: behaviour },
  prelaunch: Effect.fnUntraced(function*(c) {
    const name = `${label}.eth`
    const address = yield* resolver(c, name)

    yield* registerV1(c, { label, owner: Accounts.alice, duration: durations.active, resolver: address })

    return { name, resolver: address, owner: Accounts.alice.address }
  }),
  check: Effect.fnUntraced(function*(c, facts) {
    const actual = yield* c.read(c.v1.registry, "resolver", [namehash(String(facts["name"]))])

    yield* c.expect("resolver", actual, facts["resolver"])
  })
})

/** A DummyShapeshiftResolver of its own, configured by `setup` through calls to `mock`. */
const shapeshift = (
  id: string,
  label: string,
  cases: ReadonlyArray<string>,
  behaviour: string,
  setup: (c: Context.Context, mock: Context.Target<Abi>, name: string) => Effect.Effect<void, Context.Error>
): Fixture =>
  bound(id, label, cases, behaviour, (c, name) =>
    Effect.gen(function*() {
      const mock = yield* c.deploy({ name: "mocks/DummyShapeshiftResolver", abi: c.mocks.resolvers.shapeshift.abi })

      yield* setup(c, mock, name)

      return mock.address
    }))

/**
 * Names bound to every resolver behaviour: generations, mocks and misbehaving contracts.
 */
export const resolvers: ReadonlyArray<Fixture> = [
  bound("resolver.none", "rsv-none", ["M:B13"], "none", () => Effect.succeed(zeroAddress)),
  bound("resolver.eoa", "rsv-eoa", ["M:B14", "R05"], "eoa", () => Effect.succeed(Accounts.bob.address)),
  bound(
    "resolver.not-a-resolver",
    "rsv-wrapper",
    ["R06"],
    "not-a-resolver",
    (c) => Effect.succeed(c.v1.nameWrapper.address)
  ),
  bound(
    "resolver.offchain-database",
    "rsv-offchain-db",
    ["R34"],
    "erc7884",
    (c) => Effect.succeed(c.mocks.resolvers.offchainDatabase.address)
  ),
  bound(
    "resolver.reverting",
    "rsv-reverting",
    ["M:B15", "R08"],
    "reverting",
    (c) => Effect.succeed(c.mocks.hostile.revert.address)
  ),
  bound(
    "resolver.gas-burner",
    "rsv-gas",
    ["R13"],
    "gas-burner",
    (c) => Effect.succeed(c.mocks.hostile.burnGas.address)
  ),
  bound(
    "resolver.returndata-bomb",
    "rsv-bomb",
    ["R14"],
    "returndata-bomb",
    (c) => Effect.succeed(c.mocks.hostile.returnLarge.address)
  ),
  {
    ...bound(
      "resolver.public-resolver-v2.unknown",
      "rsv-prv2",
      ["M:B4", "R26"],
      "public-resolver-v2",
      (c) => Effect.map(c.v2, (v2) => v2.publicResolver.address)
    ),
    v2: true
  },
  shapeshift("resolver.no-erc165", "rsv-old", ["R11", "M:B2"], "no-erc165", (c, mock, name) =>
    Effect.gen(function*() {
      yield* c.call(mock, "setOld", [true])
      yield* c.call(mock, "setResponse", [addrCall(name), addressAnswer(Accounts.alice.address)])
    })),
  // No answer configured: `addr` returns empty data.
  shapeshift("resolver.empty-answer", "rsv-empty", ["R07", "M:B17"], "empty-answer", () => Effect.void),
  // An answer that is not a multiple of 32 bytes, which the mock raises as revert data.
  shapeshift(
    "resolver.malformed-answer",
    "rsv-malformed",
    ["R15", "M:B17"],
    "malformed-answer",
    (c, mock, name) => c.call(mock, "setResponse", [addrCall(name), "0x123456"])
  ),
  shapeshift(
    "resolver.unsupported-profile",
    "rsv-unsupported",
    ["R09"],
    "unsupported-profile",
    (c, mock) =>
      Effect.gen(function*() {
        yield* c.call(mock, "setExtended", [true])
        yield* c.call(mock, "setRevertUnsupportedResolverProfile", [true])
      })
  ),
  shapeshift("resolver.offchain", "rsv-offchain", ["M:B10"], "offchain", (c, mock, name) =>
    Effect.gen(function*() {
      yield* c.call(mock, "setExtended", [true])
      yield* c.call(mock, "setOffchain", [true])
      yield* c.call(mock, "setResponse", [addrCall(name), addressAnswer(Accounts.alice.address)])
    })),
  shapeshift(
    "resolver.spoofed-offchain-lookup",
    "rsv-spoofed",
    ["M:B12"],
    "spoofed-offchain-lookup",
    (c, mock, name) =>
      Effect.gen(function*() {
        const spoofed = encodeErrorResult({
          abi: Abis.shared.errors,
          errorName: "OffchainLookup",
          args: [Accounts.bob.address, ["data:application/json,{\"data\":\"0x\"}"], "0x", "0x00000000", "0x"]
        })

        yield* c.call(mock, "setExtended", [true])
        yield* c.call(mock, "setResponse", [addrCall(name), spoofed])
      })
  ),
  {
    // ENSIP-10: the parent's extended resolver answers for `child.rsv-wildcard.eth`, which has no registry record.
    // `exact.rsv-wildcard.eth` has its own resolver, which wins.
    ...shapeshift(
      "resolver.wildcard",
      "rsv-wildcard",
      ["M:B9", "R01", "R03", "R04", "H25"],
      "wildcard",
      (c, mock) =>
        Effect.gen(function*() {
          yield* c.call(mock, "setExtended", [true])
          yield* c.call(mock, "setResponse", [addrCall("child.rsv-wildcard.eth"), addressAnswer(Accounts.bob.address)])
        })
    ),
    postlaunch: Effect.fnUntraced(function*(c) {
      const exact = yield* v1Subname(c, {
        parent: "rsv-wildcard.eth",
        label: "exact",
        parentOwner: Accounts.alice,
        owner: Accounts.alice.address
      })
      yield* setV1Records(c, {
        resolver: exact.resolver,
        node: exact.node,
        from: Accounts.alice,
        records: { addresses: [[coins.eth, Accounts.carol.address]] }
      })

      return { wildcardChild: "child.rsv-wildcard.eth", wildcardAddress: Accounts.bob.address, exact: exact.name }
    })
  },
  {
    id: "resolver.frozen-2019",
    cases: ["M:B2", "R12"],
    tags: { kind: "v1-unwrapped", resolver: "frozen-2019" },
    // A `.eth` name pointing at the 2019 resolver, whose records only the old registry's owner of the same node
    // could write, as on mainnet before the 2020 migration.
    prelaunch: Effect.fnUntraced(function*(c) {
      const resolver = c.v1.legacy.publicResolver2019.address
      const registry = c.v1.legacy.registry

      const ethOnOld = yield* c.read(registry, "owner", [namehash("eth")])
      if (ethOnOld === zeroAddress) {
        yield* c.call(registry, "setSubnodeOwner", [zeroHash, labelhash("eth"), Accounts.owner.address])
      }
      yield* c.call(registry, "setSubnodeOwner", [namehash("eth"), labelhash("rsv-2019"), Accounts.alice.address])

      const name = yield* registerV1(c, {
        label: "rsv-2019",
        owner: Accounts.alice,
        duration: durations.active,
        resolver
      })
      yield* setV1Records(c, {
        resolver,
        node: name.node,
        from: Accounts.alice,
        records: { addresses: [[coins.eth, Accounts.alice.address]], texts: { url: "https://2019.example" } }
      })

      return { name: name.name, resolver, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const url = yield* c.read(
        { address: factAddress(facts, "resolver"), abi: Abis.v1.publicResolver },
        "text",
        [namehash(String(facts["name"])), "url"]
      )

      yield* c.expect("url", url, "https://2019.example")
    })
  },
  {
    id: "resolver.2020",
    cases: ["M:B2", "R12"],
    tags: { kind: "v1-unwrapped", resolver: "public-resolver-2020" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const resolver = c.v1.legacy.publicResolver2020Feb.address

      const name = yield* registerV1(c, {
        label: "rsv-2020",
        owner: Accounts.alice,
        duration: durations.active,
        resolver
      })
      yield* setV1Records(c, {
        resolver,
        node: name.node,
        from: Accounts.alice,
        records: { addresses: [[coins.eth, Accounts.alice.address]], texts: { url: "https://2020.example" } }
      })

      return { name: name.name, resolver, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const url = yield* c.read(
        { address: factAddress(facts, "resolver"), abi: Abis.v1.publicResolver },
        "text",
        [namehash(String(facts["name"])), "url"]
      )

      yield* c.expect("url", url, "https://2020.example")
    })
  },
  {
    id: "resolver.registry-reverts",
    sepolia: true,
    cases: ["M:B16", "R19", "R20"],
    tags: { kind: "v2-native", resolver: "registry-reverts" },
    v2: true,
    // `x.rsv-badregistry.eth` resolves through a subregistry whose `getResolver` reverts with an OffchainLookup it
    // did not expect. Mainnet wraps it in ResolutionError.
    postlaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const name = yield* registerV2(c, { label: "rsv-badregistry", owner: Accounts.alice, duration: durations.active })
      const registry = yield* c.deploy({ name: "mocks/MockRevertingRegistry", abi: c.mocks.revertingRegistry.abi })
      yield* c.call(v2.ethRegistry, "setSubregistry", [name.tokenId, registry.address], { account: Accounts.alice })

      const revert = encodeErrorResult({
        abi: Abis.shared.errors,
        errorName: "OffchainLookup",
        args: [registry.address, ["https://ensforge.invalid/"], "0x", "0x00000000", "0x"]
      })
      yield* c.call(registry, "setRevertData", [toFunctionSelector("getResolver(string)"), revert])

      return { name: `x.${name.name}`, registry: registry.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      const mounted = yield* c.read(v2.ethRegistry, "getSubregistry", ["rsv-badregistry"])

      yield* c.expect("subregistry", mounted, facts["registry"])
    })
  }
]
