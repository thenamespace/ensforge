import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Name, PrimaryName } from "@ensforge/sdk/effect"
import { Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import {
  type Address,
  concat,
  encodeAbiParameters,
  encodeFunctionData,
  type Hex,
  labelhash,
  namehash,
  stringToHex,
  toFunctionSelector,
  zeroAddress
} from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { Mainnet } from "../../devnet/index.ts"
import { mainnetClient } from "./reads.test-utils.ts"

const reverseNode = (address: Address, namespace = "addr") =>
  namehash(`${address.slice(2).toLowerCase()}.${namespace}.reverse`)

DevnetTest.layer(Mainnet)("PrimaryName reads on the Mainnet devnet", (it) => {
  // Sets `account`'s `addr.reverse` name through the current reverse registrar, as raw string bytes.
  const setName = (account: (typeof accounts)[keyof typeof accounts], name: Hex) =>
    Effect.flatMap(mainnetClient, ({ l1 }) =>
      l1.send({
        account,
        to: l1.ensV1.reverseRegistrar.address,
        data: concat([toFunctionSelector("setName(string)"), encodeAbiParameters([{ type: "bytes" }], [name])])
      }))

  it.effect(
    "reads verified primary names from every reverse namespace and registrar generation",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const ids = [
          "primary.addr-reverse",
          "primary.default-reverse",
          "primary.both",
          "primary.contract",
          "primary.reverse-2017",
          "primary.reverse-2020"
        ]
        const fixtures = yield* Effect.forEach(ids, l1.fixtures.byId)

        const names = yield* Effect.forEach(
          fixtures,
          (fixture) => PrimaryName.get({ address: factAddress(fixture.facts, "address"), strict: true })
        ).pipe(Effect.provide(layer))

        // `addr.reverse` takes priority over `default.reverse`, and a contract reads like an account.
        assert.deepStrictEqual(names, [
          "rev-alice.eth",
          "rev-bob.eth",
          "rev-carol.eth",
          "rev-contract.eth",
          "rev-2017.eth",
          "rev-2020.eth"
        ])
      }),
    { meta: { cases: ["M:C3", "P01", "P05", "P22", "M:D10"] } }
  )

  it.effect(
    "reads many primary names aligned with the addresses, null where there is none",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.forEach(["primary.addr-reverse", "primary.mismatch"], l1.fixtures.byId)
        const [named, mismatch] = fixtures.map((fixture) => factAddress(fixture.facts, "address"))
        // An address with no reverse record at all, so its reverse name has no resolver.
        const unset = "0x00000000000000000000000000000000000E5F17"

        const names = yield* PrimaryName.getMany({
          addresses: [named ?? zeroAddress, unset, mismatch ?? zeroAddress, named ?? zeroAddress]
        }).pipe(Effect.provide(layer))

        assert.deepStrictEqual(names, ["rev-alice.eth", null, null, "rev-alice.eth"])
      }),
    { meta: { cases: ["P17"] } }
  )

  it.effect(
    "reads the default primary name, verified against the name's default EVM address",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.forEach(["primary.default-reverse", "primary.both"], l1.fixtures.byId)
        const addresses = fixtures.map((fixture) => factAddress(fixture.facts, "address"))

        const [verified, unverified] = yield* Effect.all([
          Effect.forEach(addresses, (address) => PrimaryName.get({ address, coin: "default" })),
          Effect.forEach(addresses, (address) => PrimaryName.get({ address, coin: "default", verify: false }))
        ]).pipe(Effect.provide(layer))

        // The names have an ETH address but no default EVM address, so they do not resolve back for every chain.
        assert.deepStrictEqual(verified, [null, null])
        assert.deepStrictEqual(unverified, ["rev-bob.eth", "rev-carol-default.eth"])
      }),
    { meta: { cases: ["M:C3"] } }
  )

  it.effect(
    "answers null for names that do not resolve back or are not normalized, unless verification is off",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const ids = ["primary.mismatch", "primary.at-registration", "primary.not-normalized"]
        const addresses = (yield* Effect.forEach(ids, l1.fixtures.byId)).map((fixture) =>
          factAddress(fixture.facts, "address")
        )

        const [verified, unverified, errors] = yield* Effect.all([
          Effect.forEach(addresses, (address) => PrimaryName.get({ address })),
          Effect.forEach(addresses, (address) => PrimaryName.get({ address, verify: false })),
          Effect.forEach(addresses, (address) => Effect.flip(PrimaryName.get({ address, strict: true })))
        ]).pipe(Effect.provide(layer))
        const notNormalized = yield* Effect.flip(
          PrimaryName.get({ address: addresses[2] ?? zeroAddress, verify: false, strict: true })
        ).pipe(Effect.provide(layer))

        assert.deepStrictEqual(verified, [null, null, null])
        // `Rev-Approved.eth` is never normalized into a primary name.
        assert.deepStrictEqual(unverified, ["v1-plain.eth", "rev-registered.eth", null])
        assert.deepStrictEqual(errors.map((error) => [error._tag, error.reason._tag, error.operation]), [
          ["ResolverError", "PrimaryNameMismatch", "PrimaryName.get"],
          ["ResolverError", "PrimaryNameMismatch", "PrimaryName.get"],
          ["ResolverError", "PrimaryNameMismatch", "PrimaryName.get"]
        ])
        assert.deepStrictEqual([notNormalized._tag, notNormalized.reason._tag], ["InputError", "InvalidName"])
      }),
    { meta: { cases: ["P07", "P08", "P26"] } }
  )

  it.effect(
    "stops at an addr.reverse resolver without a name, and never falls back to the default name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const carol = accounts.carol.address
        const empty = yield* l1.fixtures.byId("resolver.empty-answer")
        const resolvers: ReadonlyArray<readonly [string, Address]> = [
          // The 2017 reverse resolver, an ENSIP-3 resolver with no name for carol.
          ["ENSIP-3 resolver", l1.ensV1.legacy.defaultReverseResolver2017.address],
          ["reverting resolver", l1.mocks.hostile.revert.address],
          ["resolver without code", accounts.bob.address],
          ["resolver without name()", factAddress(empty.facts, "resolver")]
        ]

        const read = yield* Effect.forEach(resolvers, ([, resolver]) =>
          Effect.gen(function*() {
            yield* l1.send({
              account: accounts.carol,
              to: l1.ensV1.registry.address,
              data: encodeFunctionData({
                abi: Abis.v1.ensRegistry,
                functionName: "setResolver",
                args: [reverseNode(carol), resolver]
              })
            })

            return yield* Effect.all([
              PrimaryName.get({ address: carol }),
              Effect.flip(PrimaryName.get({ address: carol, strict: true }))
            ]).pipe(Effect.provide(layer))
          }).pipe(Snapshot.isolated(Mainnet)))

        for (const [index, [name, error]] of read.entries()) {
          const label = resolvers[index]?.[0]
          assert.isNull(name, label)
          assert.deepStrictEqual([error._tag, error.reason._tag], ["ResolverError", "PrimaryNameNotSet"], label)
        }
      }),
    { meta: { cases: ["P03", "P04", "P11"] } }
  )

  it.effect(
    "answers null for stored names that are no names, and fails with PrimaryNameMismatch with strict",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const noAddress = (yield* l1.fixtures.byId("resolver.empty-answer")).name
        const carol = accounts.carol.address
        // The stored bytes, and what an unverified read answers for them. Bytes that are not UTF-8 decode with a
        // replacement character, which no name contains.
        const stored: ReadonlyArray<readonly [Hex, string | null]> = [
          [stringToHex(noAddress), noAddress],
          [stringToHex(" "), null],
          ["0xff2e657468", null]
        ]

        const read = yield* Effect.forEach(stored, ([bytes]) =>
          Effect.gen(function*() {
            yield* setName(accounts.carol, bytes)

            return yield* Effect.all([
              PrimaryName.get({ address: carol }),
              PrimaryName.get({ address: carol, verify: false })
            ]).pipe(Effect.provide(layer))
          }).pipe(Snapshot.isolated(Mainnet)))

        assert.deepStrictEqual(read, stored.map(([, unverified]) => [null, unverified]))
      }),
    { meta: { cases: ["P10", "P14", "P15"] } }
  )

  it.effect(
    "fails a primary name whose own resolver is missing, has no code or has no address as a mismatch",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const fixtures = yield* Effect.forEach(
          ["resolver.none", "resolver.eoa", "resolver.no-erc165"],
          l1.fixtures.byId
        )

        const errors = yield* Effect.forEach(fixtures, (fixture) =>
          Effect.gen(function*() {
            yield* setName(accounts.carol, stringToHex(fixture.name))

            return yield* Effect.flip(PrimaryName.get({ address: accounts.carol.address, strict: true })).pipe(
              Effect.provide(layer)
            )
          }).pipe(Snapshot.isolated(Mainnet)))

        assert.deepStrictEqual(
          errors.map((error) => [error._tag, error.reason._tag]),
          fixtures.map(() => ["ResolverError", "PrimaryNameMismatch"])
        )
        // The cause names what failed: the primary name, which has no resolver.
        const cause = errors[0]?.reason.cause
        assert.deepStrictEqual(
          [Reflect.get(Object(cause), "reason")?._tag, Reflect.get(Object(cause), "reason")?.ensName],
          ["ResolverNotFound", fixtures[0]?.name]
        )
      }),
    { meta: { cases: ["P08", "P10"] } }
  )

  it.effect(
    "follows a primary name's subname as it is created and removed",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const alice = accounts.alice
        const parent = "rev-alice.eth"
        const name = `late.${parent}`
        const read = PrimaryName.get({ address: alice.address }).pipe(Effect.provide(layer))
        const setSubname = (owner: Address, resolver: Address) =>
          l1.send({
            account: alice,
            to: l1.ensV1.registry.address,
            data: encodeFunctionData({
              abi: Abis.v1.ensRegistry,
              functionName: "setSubnodeRecord",
              args: [namehash(parent), labelhash("late"), owner, resolver, 0n]
            })
          })

        const names = yield* Effect.gen(function*() {
          yield* setName(alice, stringToHex(name))
          const beforeSubname = yield* read

          yield* setSubname(alice.address, l1.ensV1.publicResolver.address)
          yield* l1.send({
            account: alice,
            to: l1.ensV1.publicResolver.address,
            data: encodeFunctionData({
              abi: Abis.v1.publicResolver,
              functionName: "setAddr",
              args: [namehash(name), alice.address]
            })
          })
          const withSubname = yield* read

          yield* setSubname(zeroAddress, zeroAddress)
          const afterRemoval = yield* read

          return [beforeSubname, withSubname, afterRemoval]
        }).pipe(Snapshot.isolated(Mainnet))

        assert.deepStrictEqual(names, [null, name, null])
      }),
    { meta: { cases: ["P30"] } }
  )

  it.effect("never returns a primary name with an encoded label", () =>
    Effect.gen(function*() {
      const { layer } = yield* mainnetClient
      const alice = accounts.alice.address
      // `rev-alice.eth`, which resolves to alice, with its label known only by its hash.
      const encoded = `${Name.fromLabelhash(labelhash("rev-alice"))}.eth`

      const names = yield* Effect.gen(function*() {
        yield* setName(accounts.alice, stringToHex(encoded))

        return yield* Effect.all([
          PrimaryName.get({ address: alice }),
          PrimaryName.get({ address: alice, verify: false }),
          Effect.flip(PrimaryName.get({ address: alice, verify: false, strict: true }))
        ]).pipe(Effect.provide(layer))
      }).pipe(Snapshot.isolated(Mainnet))

      assert.deepStrictEqual([names[0], names[1], names[2]._tag, names[2].reason._tag], [
        null,
        null,
        "InputError",
        "InvalidName"
      ])
    }), { meta: { cases: ["P16"] } })

  it.effect(
    "reads a primary name a registry operator set for the account",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const { alice, operator } = accounts
        // `records.v1`'s ETH address is alice's.
        const fixture = yield* l1.fixtures.byId("records.v1")

        const name = yield* Effect.gen(function*() {
          yield* l1.send({
            account: alice,
            to: l1.ensV1.registry.address,
            data: encodeFunctionData({
              abi: Abis.v1.ensRegistry,
              functionName: "setApprovalForAll",
              args: [operator.address, true]
            })
          })
          yield* l1.send({
            account: operator,
            to: l1.ensV1.reverseRegistrar.address,
            data: encodeFunctionData({
              abi: Abis.v1.reverseRegistrar,
              functionName: "setNameForAddr",
              args: [alice.address, alice.address, l1.ensV1.publicResolver.address, fixture.name]
            })
          })

          return yield* PrimaryName.get({ address: alice.address, strict: true }).pipe(Effect.provide(layer))
        }).pipe(Snapshot.isolated(Mainnet))

        assert.strictEqual(name, fixture.name)
      }),
    { meta: { cases: ["A01"] } }
  )

  // A client without an L2's transport reads its primary name through Ethereum: an off-chain resolver on
  // `<coin type>.reverse` whose gateway proves the L2's state.
  it.effect(
    "fails with a gateway error, saying how to read it on the chain, when Ethereum cannot prove an L2's primary name",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const read = PrimaryName.get({ address: accounts.alice.address, coin: { chainId: 10 }, strict: true }).pipe(
          Effect.provide(layer)
        )

        const failed = yield* Effect.gen(function*() {
          yield* l1.gateways.override("l2PrimaryNames", "fail")

          return yield* Effect.flip(read)
        }).pipe(Snapshot.isolated(Mainnet))
        const hung = yield* Effect.gen(function*() {
          yield* l1.gateways.override("l2PrimaryNames", "hang")

          return yield* read.pipe(Effect.timeoutOption("1 second"))
        }).pipe(Snapshot.isolated(Mainnet))

        assert.deepStrictEqual([failed._tag, failed.reason._tag], ["GatewayError", "GatewayRequestFailed"])
        assert.include(failed.message, "a transport for chain 10")
        assert.isTrue(Option.isNone(hung))
      }),
    { meta: { cases: ["P32", "X01", "X12"] } }
  )
})
