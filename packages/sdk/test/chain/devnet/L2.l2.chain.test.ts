import { assert } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { encodeAbiParameters, encodeFunctionData, type Hex, namehash, toHex, zeroAddress } from "viem"
import { packetToBytes, toCoinType } from "viem/ens"

import { accounts, gatewaySigner } from "../../devnet/accounts.ts"
import { toDeployment, toNamespaces } from "../../devnet/deployment.ts"
import { l2Records } from "../../devnet/fixtures/builders/l2.ts"
import { L2 } from "../../devnet/index.ts"
import { l2Chains } from "../../devnet/modules/l2Namespaces.ts"

const chains = ["base", "optimism", "linea", "celo"] as const

DevnetTest.layer(L2)("L2 devnet", (it) => {
  it.effect("makes the owner every L2 family's registrar, under the family's parent name", () =>
    Effect.gen(function*() {
      const base = yield* Devnet.chain(L2, "base")
      const optimism = yield* Devnet.chain(L2, "optimism")
      const linea = yield* Devnet.chain(L2, "linea")
      const celo = yield* Devnet.chain(L2, "celo")
      const owner = accounts.owner.address

      const basenames = base.l2Namespaces.basenames!
      const baseState = yield* base.use((client) =>
        Promise.all([
          client.readContract({
            address: basenames.registry.address,
            abi: Abis.v1.ensRegistry,
            functionName: "owner",
            args: [namehash("base.eth")]
          }),
          client.readContract({
            address: basenames.baseRegistrar.address,
            abi: Abis.basenames.baseRegistrar,
            functionName: "controllers",
            args: [owner]
          })
        ])
      )
      const namespaceControllers = yield* Effect.forEach(
        [base, optimism],
        (chain) =>
          chain.use((client) =>
            client.readContract({
              address: chain.l2Namespaces.namespace!.nodeRegistryResolver.address,
              abi: Abis.namespace.nodeRegistryResolver,
              functionName: "controllers",
              args: [owner]
            })
          )
      )
      const lineaNames = linea.l2Namespaces.linea!
      const lineaOwner = yield* linea.use((client) =>
        client.readContract({
          address: lineaNames.registry.address,
          abi: Abis.v1.ensRegistry,
          functionName: "owner",
          args: [namehash("linea.eth")]
        })
      )
      const celoRegistrar = yield* celo.use((client) =>
        client.readContract({
          address: celo.l2Namespaces.celonames!.registry.address,
          abi: Abis.celonames.registry,
          functionName: "isRegistrar",
          args: [owner]
        })
      )

      assert.deepStrictEqual(baseState, [basenames.baseRegistrar.address, true])
      assert.deepStrictEqual(namespaceControllers, [true, true])
      assert.strictEqual(lineaOwner, lineaNames.baseRegistrar.address)
      assert.isTrue(celoRegistrar)
      assert.isNull(optimism.l2Namespaces.basenames)
      assert.isNull(celo.l2Namespaces.namespace)
    }))

  it.effect("places ENS's L2ReverseRegistrar for each chain's coin type at its mainnet address, except on Celo", () =>
    Effect.gen(function*() {
      const address = Deployments.l2ReverseRegistrars[l2Chains.base]

      const coinTypes = yield* Effect.forEach(
        ["base", "optimism", "linea"] as const,
        (name) =>
          Effect.flatMap(
            Devnet.chain(L2, name),
            (chain) =>
              chain.use((client) =>
                client.readContract({ address, abi: Abis.v1.l2ReverseRegistrar, functionName: "coinType" })
              )
          )
      )
      const celo = yield* Devnet.chain(L2, "celo")
      const celoCode = yield* celo.use((client) => client.getCode({ address }))

      assert.deepStrictEqual(coinTypes, [
        0x8000_0000n | BigInt(l2Chains.base),
        0x8000_0000n | BigInt(l2Chains.optimism),
        0x8000_0000n | BigInt(l2Chains.linea)
      ])
      assert.isUndefined(celoCode)
    }))

  it.effect("has the families' Ethereum resolvers trust the gateway signer and read the devnet's registry", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(L2, "l1")
      const families = l1.l2Families
      const mainnetRegistry = Deployments.mainnet.v1.contracts.registry

      const trust = yield* l1.use((client) =>
        Promise.all([
          client.readContract({
            address: families.basenames.address,
            abi: families.basenames.abi,
            functionName: "signers",
            args: [gatewaySigner.address]
          }),
          families.durin.read.signer(),
          families.namespace.v2.read.routes([2n]).then(([, signer]) => signer)
        ])
      )
      const registry = yield* l1.use((client) =>
        Promise.all([
          families.durin.read.nameWrapper(),
          client.readContract({
            address: mainnetRegistry,
            abi: Abis.v1.ensRegistry,
            functionName: "owner",
            args: [namehash("namewrapper.eth")]
          }),
          l1.ensV1.registry.read.owner([namehash("namewrapper.eth")])
        ])
      )

      assert.deepStrictEqual(trust, [true, gatewaySigner.address, gatewaySigner.address])
      assert.strictEqual(registry[0], l1.ensV1.nameWrapper.address)
      assert.strictEqual(registry[1], registry[2])
    }))

  it.effect("describes every family in the deployment profile, so each parent's resolver names its namespace", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(L2, "l1")
      const l2 = yield* Effect.all({
        base: Devnet.chain(L2, "base"),
        optimism: Devnet.chain(L2, "optimism"),
        linea: Devnet.chain(L2, "linea"),
        celo: Devnet.chain(L2, "celo")
      })
      const namespaces = toNamespaces({
        chainId: l1.chainId,
        l2Families: l1.l2Families,
        l2: {
          base: l2.base.l2Namespaces,
          optimism: l2.optimism.l2Namespaces,
          linea: l2.linea.l2Namespaces,
          celo: l2.celo.l2Namespaces
        }
      })
      const profile = toDeployment({
        chainId: l1.chainId,
        ensV1: l1.ensV1,
        ensV2: l1.ensV2,
        cutover: l1.cutover,
        namespaces
      })
      const parents = yield* l1.fixtures.where({ kind: "l2-parent" })

      const found = parents.map((parent): string | undefined =>
        Deployments.namespaceOf({ profile, resolver: String(parent.facts["resolver"]) })
      )

      assert.strictEqual(parents.length, 9)
      assert.deepStrictEqual(found, parents.map(({ tags }) => tags["namespace"]))
    }))

  it.effect("seeds each L2 fixture on its own chain", () =>
    Effect.gen(function*() {
      const seeded = yield* Effect.forEach(chains, (name) =>
        Effect.map(Devnet.chain(L2, name), (chain) => chain.l2Fixtures.manifest))
      const base = yield* Devnet.chain(L2, "base")
      const optimism = yield* Devnet.chain(L2, "optimism")

      const basename = yield* base.l2Fixtures.byId("namespaces.basenames.active")
      const missing = yield* Effect.flip(optimism.l2Fixtures.byId("namespaces.basenames.active"))
      const subname = yield* base.l2Fixtures.byId("namespaces.basenames.subname")

      assert.deepStrictEqual(
        seeded.map(({ profile }) =>
          profile
        ),
        [...chains]
      )
      assert.isTrue(seeded.every(({ fixtures }) => fixtures.length > 0))
      assert.strictEqual(basename.name, "alice.base.eth")
      assert.strictEqual(missing._tag, "FixtureError")
      assert.strictEqual(subname.node, namehash("sub.subparent.base.eth"))
    }))

  // What ENSv2's Universal Resolver on Ethereum answers for `data` on `name`, following CCIP-Read.
  const resolve = Effect.fnUntraced(function*(name: string, data: Hex) {
    const l1 = yield* Devnet.chain(L2, "l1")
    const [result] = yield* l1.use((client) =>
      client.readContract({
        address: l1.ensV2.universalResolver.address,
        abi: Abis.v2.universalResolver,
        functionName: "resolve",
        args: [toHex(packetToBytes(name)), data]
      })
    )

    return result
  })
  const urlOf = (name: string) =>
    resolve(
      name,
      encodeFunctionData({ abi: Abis.shared.textResolver, functionName: "text", args: [namehash(name), "url"] })
    )
  const encodedText = (value: string) => encodeAbiParameters([{ type: "string" }], [value])

  it.effect("resolves every family's active L2 names on Ethereum through the family's gateway", () =>
    Effect.gen(function*() {
      const active = (yield* Effect.forEach(chains, (name) =>
        Effect.flatMap(Devnet.chain(L2, name), (chain) =>
          chain.l2Fixtures.where({ kind: "l2-name", state: "active" })))).flat()

      const urls = yield* Effect.forEach(active, ({ name }) =>
        urlOf(name))

      assert.deepStrictEqual(
        [
          ...new Set(active.map(({ tags }) =>
            tags["namespace"]
          ))
        ].sort(),
        ["basenames", "celonames", "durin", "linea", "namespace"]
      )
      assert.deepStrictEqual(
        urls,
        active.map(({ name }) =>
          encodedText(l2Records(name, zeroAddress).url)
        )
      )
    }))

  it.effect("answers names under a Namespace off-chain parent from the off-chain database", () =>
    Effect.gen(function*() {
      const url = yield* urlOf("anyone.ns-offchain.eth")

      assert.strictEqual(url, encodedText("https://ensforge.com/offchain"))
    }))

  it.layer(DevnetTest.isolated(L2), { buildPerTest: true })((it) => {
    it.effect("answers an L2 primary name on Ethereum from the chain's L2ReverseRegistrar", () =>
      Effect.gen(function*() {
        const base = yield* Devnet.chain(L2, "base")
        const reverseName = `${accounts.alice.address.slice(2).toLowerCase()}.${
          toCoinType(l2Chains.base).toString(16)
        }.reverse`

        yield* base.send({
          account: accounts.alice,
          to: base.l2Namespaces.reverseRegistrar!.address,
          data: encodeFunctionData({
            abi: Abis.v1.l2ReverseRegistrar,
            functionName: "setName",
            args: ["alice.base.eth"]
          })
        })
        const primary = yield* resolve(
          reverseName,
          encodeFunctionData({ abi: Abis.shared.nameResolver, functionName: "name", args: [namehash(reverseName)] })
        )

        assert.strictEqual(primary, encodedText("alice.base.eth"))
      }))
  })
})
