import { assert, describe, layer } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Ensforge, Name, PrimaryName, Records, Resolver, Wrapper } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { decodeFunctionResult, encodeFunctionData, http, isAddress, namehash } from "viem"
import { mainnet } from "viem/chains"

import { rpcUrl } from "./live.test-utils.ts"

// Read-only: the mainnet area holds no funds and signs nothing. Every name below was read on mainnet on 2026-12-21
// with this client; the tests assert only what has held for years, or that a name resolves to some address.
const url = rpcUrl("ENSFORGE_MAINNET_RPC_URL")

describe.skipIf(url === "")("mainnet (needs ENSFORGE_MAINNET_RPC_URL)", () => {
  layer(Ensforge.layer({ chain: mainnet, transports: { [mainnet.id]: http(url) }, publicRpc: false }), {
    excludeTestServices: true
  })("Reads on mainnet", (it) => {
    it.effect("resolves an ENSv1 name and an ENSv2-migrated name, and answers a raw resolver call", () =>
      Effect.gen(function*() {
        const vitalik = yield* Records.getAddress({ name: "vitalik.eth", strict: true })
        const nick = yield* Records.getAddress({ name: "nick.eth", strict: true })
        const raw = yield* Resolver.resolve({
          name: "nick.eth",
          data: encodeFunctionData({
            abi: Abis.shared.addrResolver,
            functionName: "addr",
            args: [namehash("nick.eth")]
          })
        })

        assert.strictEqual(vitalik, "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045")
        assert.strictEqual(nick, "0xb8c2C29ee19D8307cb7255e1Cd9CbDE883A267d5")
        assert.strictEqual(
          decodeFunctionResult({ abi: Abis.shared.addrResolver, functionName: "addr", data: raw.data }),
          nick
        )
      }))

    it.effect("reads an address's primary name and a name's avatar as a URL a browser loads", () =>
      Effect.gen(function*() {
        const primary = yield* PrimaryName.get({ address: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045" })
        const avatar = yield* Records.getAvatar({ name: "nick.eth", strict: true })

        assert.strictEqual(primary, "vitalik.eth")
        assert.match(avatar, /^(https:|data:)/)
      }))

    it.effect("resolves off-chain names through CCIP-Read and places them with their provider", () =>
      Effect.gen(function*() {
        const coinbase = yield* Records.getAddress({ name: "jesse.cb.id", strict: true })
        const coinbaseLocation = yield* Name.getLocation({ name: "jesse.cb.id" })
        // A uni.eth name with an address record. The Uniswap gateway refuses `uni.eth` itself.
        const uniswap = yield* Records.getAddress({ name: "brantly.uni.eth", strict: true })
        const uniswapLocation = yield* Name.getLocation({ name: "brantly.uni.eth" })

        assert.strictEqual(coinbase, "0x849151d7D0bF1F34b70d5caD5149D28CC2308bf1")
        assert.deepInclude(coinbaseLocation, { kind: "offchain", parent: "cb.id" })
        assert.strictEqual(coinbaseLocation?.kind === "offchain" ? coinbaseLocation.provider?.id : null, "coinbase")
        assert.isTrue(isAddress(uniswap))
        assert.deepInclude(uniswapLocation, { kind: "offchain", parent: "uni.eth" })
        assert.strictEqual(uniswapLocation?.kind === "offchain" ? uniswapLocation.provider?.id : null, "uniswap")
      }))

    // The client reaches no L2, so these reads go through the L1 resolvers' CCIP-Read gateways: a strict read would
    // fail with ChainNotConfigured instead.
    it.effect("resolves L2 names from Base and Linea through their L1 resolvers", () =>
      Effect.gen(function*() {
        const basename = yield* Records.getAddress({ name: "jesse.base.eth" })
        const basenameState = yield* Name.get({ name: "jesse.base.eth" })
        const linea = yield* Records.getAddress({ name: "brantly.linea.eth" })
        const lineaLocation = yield* Name.getLocation({ name: "brantly.linea.eth" })

        assert.strictEqual(basename, "0x2211d1D0020DAEA8039E46Cf1367962070d77DA9")
        assert.deepInclude(basenameState, { kind: "l2", status: "external", chainId: 8453 })
        assert.deepInclude(basenameState.location, { kind: "l2", id: "basenames", parent: "base.eth" })
        assert.isTrue(isAddress(linea ?? ""))
        assert.deepInclude(lineaLocation, { kind: "l2", id: "linea", parent: "linea.eth", chainId: 59144 })
      }))

    it.effect("resolves a DNS name through DNSSEC, which ENS's registry does not hold", () =>
      Effect.gen(function*() {
        const address = yield* Records.getAddress({ name: "gregskril.com", strict: true })
        const state = yield* Name.get({ name: "gregskril.com" })

        assert.isTrue(isAddress(address))
        // A DNS name without an ENS registration stays claimable.
        assert.deepInclude(state, { kind: "available", owner: null })
      }))

    it.effect("reads a wrapped name's burned fuses and an ENSv1 name's place in the registry", () =>
      Effect.gen(function*() {
        // Wrapped in March 2023 (NameWrapper `NameWrapped` logs near block 16934000) with PARENT_CANNOT_CONTROL, which
        // cannot be unburned before its expiry in 2030.
        const fuses = yield* Wrapper.getFuses({ name: "firstwrappedname.eth" })
        const vitalik = yield* Name.get({ name: "vitalik.eth" })

        assert.isNotNull(fuses)
        assert.includeMembers([...(fuses?.burned ?? [])], ["parentCannotControl", "isDotEth"])
        assert.strictEqual(fuses?.chainId, 1)
        assert.deepInclude(vitalik, {
          kind: "v1-unwrapped",
          protocol: "v1",
          location: null,
          registry: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e",
          manager: "0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045"
        })
      }))
  })
})
