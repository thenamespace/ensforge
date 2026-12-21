import { assert, layer } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import type { Ensforge as Client } from "@ensforge/sdk"
import { Ensforge, Indexer, Name } from "@ensforge/sdk/effect"
import * as Wagmi from "@ensforge/sdk/effect/Wagmi"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { createPublicClient, createWalletClient, http } from "viem"
import { getChainId, readContract } from "viem/actions"
import { baseSepolia, foundry, sepolia } from "viem/chains"
import { createConfig } from "wagmi"

import { accountOf } from "./accounts.test-utils.ts"
import { liveClient, rpcUrl, transports } from "./live.test-utils.ts"

const sepoliaRpc = () => http(rpcUrl("ENSFORGE_SEPOLIA_RPC_URL"))

// `eth` is registered in ENSv2's root registry: a read that only answers on the live v2 deployment.
const readEth = (ens: Client.Ensforge) => Name.get({ name: "eth" }).pipe(Effect.provideService(Ensforge.Ensforge, ens))

layer(liveClient("client"), { excludeTestServices: true })("Client setup on Sepolia", (it) => {
  it.effect("makes a Sepolia client that picks the Sepolia deployment and reads ENSv2 through it", () =>
    Effect.gen(function*() {
      const ens = yield* Ensforge.make({ chain: sepolia, transports: transports(), publicRpc: false })

      const eth = yield* readEth(ens)

      assert.deepStrictEqual(ens.chain, { id: sepolia.id, name: sepolia.name })
      assert.strictEqual(ens.deployment, Deployments.sepolia)
      assert.strictEqual(ens.deployment.v2?.status, "active")
      assert.deepInclude(eth, { protocol: "v2", kind: "v2-native", status: "registered" })
    }))

  it.effect("makes a client from a viem public client and from a viem wallet client", () =>
    Effect.gen(function*() {
      const account = accountOf("client")
      const fromPublic = yield* Ensforge.fromViem(createPublicClient({ chain: sepolia, transport: sepoliaRpc() }), {
        publicRpc: false
      })
      const fromWallet = yield* Ensforge.fromViem(
        createWalletClient({ chain: sepolia, transport: sepoliaRpc(), account }),
        { transports: { [sepolia.id]: sepoliaRpc() }, publicRpc: false }
      )

      const [read, signed] = yield* Effect.all([readEth(fromPublic), readEth(fromWallet)])

      assert.strictEqual(fromPublic.deployment, Deployments.sepolia)
      assert.isUndefined(fromPublic.account)
      assert.strictEqual(fromWallet.account, account.address)
      assert.strictEqual(read.owner, signed.owner)
      assert.isNotNull(read.owner)
    }))

  it.effect("reaches Base Sepolia through its transport, and refuses it without one", () =>
    Effect.gen(function*() {
      const l1Only = yield* Ensforge.make({
        chain: sepolia,
        transports: { [sepolia.id]: sepoliaRpc() },
        publicRpc: false
      })

      const client = yield* Ensforge.viemClient({ chainId: baseSepolia.id })
      const chainId = yield* Effect.tryPromise(() => getChainId(client))
      const refused = yield* Effect.flip(
        Ensforge.viemClient({ chainId: baseSepolia.id }).pipe(Effect.provideService(Ensforge.Ensforge, l1Only))
      )

      assert.strictEqual(chainId, baseSepolia.id)
      assert.strictEqual(refused.reason._tag, "ChainNotConfigured")
    }))

  it.effect("makes a client from a wagmi config for Sepolia and Base Sepolia", () =>
    Effect.gen(function*() {
      const config = createConfig({ chains: [sepolia, baseSepolia], transports: transports(), storage: null })

      const ens = yield* Wagmi.fromConfig(config)
      const eth = yield* readEth(ens)
      const base = yield* Ensforge.viemClient({ chainId: baseSepolia.id }).pipe(
        Effect.provideService(Ensforge.Ensforge, ens)
      )

      assert.strictEqual(ens.chain.id, sepolia.id)
      assert.strictEqual(ens.deployment, Deployments.sepolia)
      assert.strictEqual(eth.protocol, "v2")
      assert.strictEqual(base.chain?.id, baseSepolia.id)
    }))

  it.effect("refuses a chain without an ENS deployment with UnknownChain", () =>
    Effect.gen(function*() {
      const transport = { [foundry.id]: sepoliaRpc() }

      const fromChain = yield* Effect.flip(Ensforge.make({ chain: foundry, transports: transport }))
      const fromViem = yield* Effect.flip(
        Ensforge.fromViem(createPublicClient({ chain: foundry, transport: sepoliaRpc() }))
      )

      assert.deepInclude(fromChain, { chainId: foundry.id })
      assert.strictEqual(fromChain.reason._tag, "UnknownChain")
      assert.strictEqual(fromViem.reason._tag, "UnknownChain")
    }))

  it.effect("computes the namehash, labelhash, DNS encoding and token ID the live ENSv2 contracts use", () =>
    Effect.gen(function*() {
      const v2 = Deployments.sepolia.v2.contracts
      const client = yield* Ensforge.viemClient()
      // The lane's own registrations last 28 days, so an earlier run always leaves an ENSv2 `.eth` name behind.
      const found = yield* Indexer.search({ query: "efl", match: "prefix", limit: 50 })
      const { name } = yield* Effect.fromOption(Array.findFirst(
        found.items,
        (item) => item.authority === "ensV2" && item.status === "active" && Name.split(item.name).length === 2
      ))
      const label = name.split(".")[0]!
      const state = yield* Name.get({ name })

      const [, node] = yield* Effect.tryPromise(() =>
        readContract(client, {
          address: v2.universalResolver,
          abi: Abis.v2.universalResolver,
          functionName: "findResolver",
          args: [Result.getOrThrow(Name.dnsEncode(name))]
        })
      )
      const tokenId = yield* Effect.tryPromise(() =>
        readContract(client, {
          address: v2.ethRegistry,
          abi: Abis.v2.permissionedRegistry,
          functionName: "getTokenId",
          args: [Result.getOrThrow(Name.toTokenId(name))]
        })
      )
      const owner = yield* Effect.tryPromise(() =>
        readContract(client, {
          address: v2.ethRegistry,
          abi: Abis.v2.permissionedRegistry,
          functionName: "ownerOf",
          args: [tokenId]
        })
      )

      assert.strictEqual(state.protocol, "v2")
      assert.strictEqual(Result.getOrThrow(Name.normalize(name.toUpperCase())), name)
      assert.strictEqual(node, Name.namehashUnsafe(name))
      assert.strictEqual(Name.toTokenIdUnsafe(name), BigInt(Name.labelhashUnsafe(label)))
      assert.strictEqual(tokenId, state.tokenId)
      assert.strictEqual(owner, state.owner)
      assert.strictEqual(Name.dnsDecodeUnsafe(Name.dnsEncodeUnsafe(name)), name)
    }))
})
