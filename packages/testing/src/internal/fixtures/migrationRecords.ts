import * as Abis from "@ensforge/contracts/Abis"
import * as Fuses from "@ensforge/contracts/Fuses"
import * as Effect from "effect/Effect"
import { type Address, encodeAbiParameters, encodeFunctionData, type Hex, keccak256, namehash, stringToHex } from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import { setV1Records } from "./builders/records.ts"
import type { Fixture } from "./Fixture.ts"
import { registerAndReserve } from "./migration.ts"
import { addresses, coins, contenthashes } from "./values.ts"

/**
 * The Swarm hash the first resolvers stored with `content(node)`, before ENSIP-7.
 */
export const legacyContent: Hex = keccak256(stringToHex("ensforge legacy content"))

/**
 * The 50 records of `migration.records.many`: 45 texts of 400 bytes each, two addresses, a content hash, a JSON ABI
 * and a `name` record. It also holds a public key, which no ENSv2 resolver stores.
 */
export const manyRecords = {
  texts: Object.fromEntries(
    Array.from(
      { length: 45 },
      (_, index) => [`key.${index}`, `${index}:`.padEnd(400, String.fromCharCode(97 + index % 26))]
    )
  ),
  addresses: [[coins.eth, Accounts.alice.address], [coins.btc, addresses.btcTaproot.bytes]],
  contenthash: contenthashes.ipns,
  abis: [[BigInt("1"), stringToHex(JSON.stringify([{ type: "function", name: "ping", inputs: [], outputs: [] }]))]],
  name: "mrec-many.eth"
} as const satisfies {
  readonly texts: Record<string, string>
  readonly addresses: ReadonlyArray<readonly [bigint, Hex]>
  readonly contenthash: Hex
  readonly abis: ReadonlyArray<readonly [bigint, Hex]>
  readonly name: string
}

const answer = (type: "address" | "bytes32" | "string", value: string): Hex => encodeAbiParameters([{ type }], [value])

/**
 * Names whose records a migration copies, keeps or refuses to leave behind: an ENSv1 PublicResolver profile with a
 * manager, a resolver from before ENSIP-7 and multicoin addresses, an off-chain resolver, and a locked name that
 * burned `cannotSetResolver` on the PublicResolver.
 */
export const migrationRecords: ReadonlyArray<Fixture> = [
  {
    id: "migration.records.public",
    cases: ["T08", "O30"],
    tags: { kind: "v1-unwrapped", records: "public-resolver", manager: "bob" },
    v2: true,
    launched: true,
    // alice's name on the PublicResolver, managed in the ENSv1 registry by bob.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, { label: "mrec-public" })
      yield* setV1Records(c, {
        resolver: name.resolver,
        node: name.node,
        from: Accounts.alice,
        records: {
          texts: { url: "https://mrec-public.example", description: "copied" },
          addresses: [[coins.eth, Accounts.alice.address], [coins.btc, addresses.btcSegwitV0.bytes]],
          contenthash: contenthashes.ipfs
        }
      })
      yield* c.call(c.v1.registry, "setOwner", [name.node, Accounts.bob.address], { account: Accounts.alice })

      return { ...name, owner: Accounts.alice.address, manager: Accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const node = namehash(String(facts["name"]))
      const url = yield* c.read(c.v1.publicResolver, "text", [node, "url"])
      const manager = yield* c.read(c.v1.registry, "owner", [node])

      yield* c.expect("url", url, "https://mrec-public.example")
      yield* c.expect("manager", manager, Accounts.bob.address)
    })
  },
  {
    id: "migration.records.many",
    cases: ["M12"],
    tags: { kind: "v1-unwrapped", records: "fifty" },
    v2: true,
    launched: true,
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, { label: "mrec-many" })
      const resolver = { address: name.resolver, abi: Abis.v1.publicResolver }
      yield* setV1Records(c, {
        resolver: name.resolver,
        node: name.node,
        from: Accounts.alice,
        records: {
          texts: manyRecords.texts,
          addresses: manyRecords.addresses,
          contenthash: manyRecords.contenthash,
          abis: manyRecords.abis
        }
      })
      yield* c.call(resolver, "setName", [name.node, manyRecords.name], { account: Accounts.alice })
      yield* c.call(resolver, "setPubkey", [name.node, keccak256("0x01"), keccak256("0x02")], {
        account: Accounts.alice
      })

      return { ...name, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const text = yield* c.read(c.v1.publicResolver, "text", [namehash(String(facts["name"])), "key.44"])

      yield* c.expect("text", text, manyRecords.texts["key.44"])
    })
  },
  {
    id: "migration.records.legacy",
    cases: [],
    tags: { kind: "v1-unwrapped", records: "legacy-resolver" },
    v2: true,
    launched: true,
    // A resolver without ERC-165 that answers only ENSIP-1's `addr(node)`, `content(node)` and a text record.
    prelaunch: Effect.fnUntraced(function*(c) {
      const resolver = yield* c.deploy({ name: "mocks/DummyShapeshiftResolver", abi: c.mocks.resolvers.shapeshift.abi })
      const name = yield* registerAndReserve(c, { label: "mrec-legacy" })
      const node = name.node
      yield* c.call(c.v1.registry, "setResolver", [node, resolver.address], { account: Accounts.alice })
      yield* c.call(resolver, "setOld", [true])
      yield* c.call(resolver, "setResponse", [
        encodeFunctionData({ abi: Abis.shared.addrResolver, functionName: "addr", args: [node] }),
        answer("address", Accounts.alice.address)
      ])
      yield* c.call(resolver, "setResponse", [
        encodeFunctionData({ abi: Abis.shared.contentResolver, functionName: "content", args: [node] }),
        answer("bytes32", legacyContent)
      ])
      yield* c.call(resolver, "setResponse", [
        encodeFunctionData({ abi: Abis.shared.textResolver, functionName: "text", args: [node, "url"] }),
        answer("string", "https://mrec-legacy.example")
      ])

      return { ...name, resolver: resolver.address, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const resolver = yield* c.read(c.v1.registry, "resolver", [namehash(String(facts["name"]))])

      yield* c.expect("resolver", resolver, factAddress(facts, "resolver"))
    })
  },
  {
    id: "migration.records.offchain",
    cases: ["X17"],
    tags: { kind: "v1-unwrapped", records: "offchain-resolver" },
    v2: true,
    launched: true,
    // An ENSIP-10 resolver that answers every read with OffchainLookup to a gateway that does not exist.
    prelaunch: Effect.fnUntraced(function*(c) {
      const resolver = yield* c.deploy({ name: "mocks/DummyShapeshiftResolver", abi: c.mocks.resolvers.shapeshift.abi })
      const name = yield* registerAndReserve(c, { label: "mrec-offchain" })
      yield* c.call(c.v1.registry, "setResolver", [name.node, resolver.address], { account: Accounts.alice })
      yield* c.call(resolver, "setExtended", [true])
      yield* c.call(resolver, "setOffchain", [true])
      yield* c.call(resolver, "setRevertURL", ["https://gateway.ensforge.invalid/{sender}/{data}"])
      yield* c.call(resolver, "setResponse", [
        encodeFunctionData({ abi: Abis.shared.addrResolver, functionName: "addr", args: [name.node] }),
        answer("address", Accounts.alice.address)
      ])

      return { ...name, resolver: resolver.address, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const resolver = yield* c.read(c.v1.registry, "resolver", [namehash(String(facts["name"]))])

      yield* c.expect("resolver", resolver, factAddress(facts, "resolver"))
    })
  },
  {
    id: "migration.records.locked-resolver",
    cases: ["M07"],
    tags: { kind: "v1-wrapped", fuses: "CU|CSR", records: "public-resolver" },
    v2: true,
    launched: true,
    // A locked name that burned `cannotSetResolver` on the PublicResolver: migration gives it PublicResolverV2.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, {
        label: "mrec-locked",
        wrapped: true,
        fuses: Fuses.nameWrapper.cannotUnwrap | Fuses.nameWrapper.cannotSetResolver
      })
      yield* setV1Records(c, {
        resolver: name.resolver,
        node: name.node,
        from: Accounts.alice,
        records: { texts: { url: "https://mrec-locked.example" }, addresses: [[coins.eth, Accounts.alice.address]] }
      })

      return { ...name, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const url = yield* c.read(c.v1.publicResolver, "text", [namehash(String(facts["name"])), "url"])
      const resolver: Address = yield* c.read(c.v1.registry, "resolver", [namehash(String(facts["name"]))])

      yield* c.expect("url", url, "https://mrec-locked.example")
      yield* c.expect("resolver", resolver, c.v1.publicResolver.address)
    })
  }
]
