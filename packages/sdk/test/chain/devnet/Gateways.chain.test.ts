import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Devnet, Snapshot } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpBody from "effect/http/HttpBody"
import * as HttpClient from "effect/http/HttpClient"
import {
  encodeAbiParameters,
  encodeFunctionData,
  type Hex,
  namehash,
  type PrivateKeyAccount,
  stringToHex,
  toHex
} from "viem"
import { packetToBytes } from "viem/ens"

import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"

DevnetTest.layer(Mainnet)("Mainnet gateways", (it) => {
  // An ERC-7884 write as Blockful's client sends it: the EIP-712 message the resolver's `OperationHandledOffchain`
  // names, signed by `signer`, POSTed to the gateway URL without its read suffix.
  const postWrite = Effect.fnUntraced(function*(signer: PrivateKeyAccount, data: Hex) {
    const l1 = yield* Devnet.chain(Mainnet, "l1")
    const resolver = l1.mocks.resolvers.offchainDatabase.address
    const { timestamp } = yield* l1.use((client) => client.getBlock())
    const domain = { name: "DatabaseResolver", version: "1", chainId: l1.chainId, verifyingContract: resolver }
    const message = { data, sender: resolver, expirationTimestamp: timestamp + 600n }
    const signature = yield* l1.use(() =>
      signer.signTypedData({
        domain,
        types: {
          Message: [
            { name: "data", type: "bytes" },
            { name: "sender", type: "address" },
            { name: "expirationTimestamp", type: "uint256" }
          ]
        },
        primaryType: "Message",
        message
      })
    )

    return yield* HttpClient.post(l1.gateways.routeUrl("offchainDatabase").replace("/{sender}/{data}.json", ""), {
      body: HttpBody.jsonUnsafe({
        data,
        sender: resolver,
        signature: { domain, message: { ...message, expirationTimestamp: String(timestamp + 600n) }, signature }
      })
    }).pipe(Effect.provide(FetchHttpClient.layer))
  })

  const setText = (name: string, value: string) =>
    encodeFunctionData({
      abi: Abis.v1.publicResolver,
      functionName: "setText",
      args: [namehash(name), "com.ensforge.note", value]
    })

  const textCall = (name: string, key: string) =>
    encodeFunctionData({ abi: Abis.shared.textResolver, functionName: "text", args: [namehash(name), key] })
  const encodedText = (value: string) => encodeAbiParameters([{ type: "string" }], [value])

  // What ENSv2's Universal Resolver answers for `data` on `name`, following CCIP-Read.
  const resolve = Effect.fnUntraced(function*(name: string, data: Hex) {
    const l1 = yield* Devnet.chain(Mainnet, "l1")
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

  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("stores an ERC-7884 write the name's owner signed, and answers it through CCIP-Read", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("resolver.offchain-database")

        const response = yield* postWrite(accounts.alice, setText(name, "written offchain"))
        const stored = yield* resolve(name, textCall(name, "com.ensforge.note"))

        assert.strictEqual(response.status, 200)
        assert.strictEqual(stored, encodedText("written offchain"))
      }))

    it.effect("refuses an ERC-7884 write signed by anyone but the name's owner", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("resolver.offchain-database")

        const response = yield* postWrite(accounts.bob, setText(name, "not bob's"))
        const stored = yield* resolve(name, textCall(name, "com.ensforge.note"))

        assert.strictEqual(response.status, 401)
        assert.strictEqual(stored, encodedText(""))
      }))

    // Mainnet's ExtendedDNSResolver answers its values unencoded: an address as its 20 bytes, a text as its bytes.
    it.effect("proves an off-chain DNS name's ENS1 TXT record through the DNSSEC gateway", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("dns.offchain")

        const address = yield* resolve(
          name,
          encodeFunctionData({ abi: Abis.shared.addrResolver, functionName: "addr", args: [namehash(name)] })
        )
        const url = yield* resolve(name, textCall(name, "url"))

        assert.strictEqual(address, accounts.alice.address.toLowerCase())
        assert.strictEqual(url, stringToHex("https://ensforge.com/dns"))
      }))

    it.effect("fails a route under an override until the devnet reverts", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("dns.offchain")

        const overridden = yield* Effect.gen(function*() {
          yield* l1.gateways.override("dns", "fail")

          return yield* Effect.exit(resolve(name, textCall(name, "url")))
        }).pipe(Snapshot.isolated(Mainnet))
        const reverted = yield* resolve(name, textCall(name, "url"))

        assert.isTrue(Exit.isFailure(overridden))
        assert.strictEqual(reverted, stringToHex("https://ensforge.com/dns"))
      }))
  })
})
