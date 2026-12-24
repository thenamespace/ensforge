import { assert, describe, it } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import { ConfigError, Ensforge, IndexerBigname, Write } from "@ensforge/sdk"
import { Ensforge as EffectEnsforge } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { createPublicClient, createWalletClient, custom, http } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { base, foundry, mainnet, sepolia } from "viem/chains"

import manifest from "../../package.json" with { type: "json" }

const reasonOf = (effect: Effect.Effect<unknown, ConfigError.ConfigError>) =>
  Effect.map(Effect.flip(effect), (error) => error.reason._tag)

describe("Ensforge", () => {
  it("reports the version in package.json", () => {
    assert.strictEqual(Ensforge.version, manifest.version)
  })

  it("selects the chain's built-in deployment and fills every default", () => {
    const ens = Ensforge.make({ chain: mainnet, gateways: { ipfs: "https://ipfs.example/" } })

    assert.isTrue(Ensforge.isEnsforge(ens))
    assert.strictEqual(ens.deployment, Deployments.get({ chainId: mainnet.id }))
    assert.deepStrictEqual(ens.chain, { id: 1, name: "Ethereum" })
    assert.isUndefined(ens.account)
    assert.deepInclude(ens.config, {
      ccipRead: { gatewayUrls: [] },
      batch: { multicall: { batchSize: 16_384, wait: 0 } },
      blockTag: "latest",
      simulate: true,
      gateways: {
        ipfs: "https://ipfs.example",
        arweave: "https://arweave.net",
        swarm: "https://api.gateway.ethswarm.org"
      }
    })
  })

  it("takes the signer's address from a local account", () => {
    const account = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")

    assert.strictEqual(Ensforge.make({ chain: sepolia, account }).account, account.address)
  })

  it("keys a client by its chain, lowercase account and indexer, whatever the client object", () => {
    const account = "0xAbCdEf0123456789aBCdEf0123456789AbcDEF01"
    const indexer = IndexerBigname.make({ url: "https://bigname.internal" })

    assert.strictEqual(Ensforge.cacheKey(Ensforge.make({ chain: mainnet })), "1::")
    assert.strictEqual(
      Ensforge.cacheKey(Ensforge.make({ chain: mainnet, account, indexer })),
      `1:0xabcdef0123456789abcdef0123456789abcdef01:${indexer.key}`
    )
    assert.strictEqual(
      Ensforge.cacheKey(Ensforge.make({ chain: sepolia, account })),
      Ensforge.cacheKey(Ensforge.make({ chain: sepolia, account: account.toLowerCase() as typeof account }))
    )
    assert.notStrictEqual(
      Ensforge.cacheKey(Ensforge.make({ chain: mainnet, indexer })),
      Ensforge.cacheKey(Ensforge.make({ chain: mainnet, indexer: IndexerBigname.make() }))
    )
  })

  it("keys apart clients of one chain that read another deployment or block tag, never by RPC URL", () => {
    const { chainId, namespaces, v1 } = Deployments.mainnet
    const fork = { name: "fork", chainId, v1 }
    const rpc = { [mainnet.id]: http("https://rpc.example/v2/secret") }
    const keyOf = (options: Partial<Ensforge.Ensforge.Options>) =>
      Ensforge.cacheKey(Ensforge.make({ chain: mainnet, ...options }))

    assert.match(keyOf({ deployment: fork }), /^1:::fork@0x[0-9a-f]{8}$/)
    assert.strictEqual(keyOf({ deployment: { ...fork } }), keyOf({ deployment: fork }))
    assert.notStrictEqual(keyOf({ deployment: { ...fork, namespaces } }), keyOf({ deployment: fork }))
    assert.strictEqual(keyOf({ blockTag: "finalized" }), "1:::finalized")
    assert.strictEqual(keyOf({ transports: rpc }), "1::")
  })

  // Regression: a wallet that switched accounts kept the client's first account in its key, so reads cached for one
  // account answered for the next.
  it.effect("keys a wallet getter's client by the account of the wallet it returned last", () =>
    Effect.gen(function*() {
      // A wallet on another chain, so each send stops at the chain check right after asking for the wallet.
      const walletOf = (account: `0x${string}`) =>
        createWalletClient({ account, chain: base, transport: custom({ request: () => Promise.resolve("0x2105") }) })
      let current = walletOf("0x00000000000000000000000000000000000000aa")
      const ens = Ensforge.make({ chain: mainnet, switchChain: false, wallet: () => current })
      const write = Write.fromCalls({ calls: [{ to: "0x00000000000000000000000000000000000000cc", data: "0x" }] })
      const send = Effect.flip(Effect.tryPromise(() => Write.send(ens, write)))

      const before = Ensforge.cacheKey(ens)
      yield* send
      const first = Ensforge.cacheKey(ens)
      current = walletOf("0x00000000000000000000000000000000000000bb")
      yield* send

      assert.strictEqual(before, "1::")
      assert.strictEqual(first, "1:0x00000000000000000000000000000000000000aa:")
      assert.strictEqual(Ensforge.cacheKey(ens), "1:0x00000000000000000000000000000000000000bb:")
    }))

  it.effect("fails with UnknownChain for a chain without a built-in deployment", () =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(EffectEnsforge.make({ chain: foundry }))

      assert.strictEqual(error.reason._tag, "UnknownChain")
      assert.strictEqual(error.chainId, foundry.id)
    }))

  it.effect("fails with InvalidDeployment for a deployment of another chain", () =>
    Effect.gen(function*() {
      const reason = yield* reasonOf(EffectEnsforge.make({ chain: sepolia, deployment: Deployments.mainnet }))

      assert.strictEqual(reason, "InvalidDeployment")
    }))

  it.effect("fails with ChainNotConfigured when the ENS chain has no transport and public RPCs are off", () =>
    Effect.gen(function*() {
      const reason = yield* reasonOf(EffectEnsforge.make({ chain: mainnet, publicRpc: false }))

      assert.strictEqual(reason, "ChainNotConfigured")
    }))

  it("throws the same ConfigError from the Promise API", () => {
    assert.throws(() => Ensforge.make({ chain: foundry }), ConfigError.ConfigError)
  })

  it.effect("fails with InvalidOption for a viem client without a chain", () =>
    Effect.gen(function*() {
      const client = createPublicClient({ transport: http("http://127.0.0.1:1") })
      const error = yield* Effect.flip(EffectEnsforge.fromViem(client))

      assert.deepInclude(error.reason, { _tag: "InvalidOption", option: "client.chain" })
    }))

  it("reaches the chains L2 names live on through their public RPC, one client per chain", () => {
    const ens = Ensforge.make({ chain: mainnet })

    const client = Ensforge.viemClient(ens, { chainId: base.id })

    assert.strictEqual(client.chain?.id, base.id)
    assert.strictEqual(Ensforge.viemClient(ens, { chainId: base.id }), client)
  })

  it.effect("fails with ChainNotConfigured for a chain it cannot reach", () =>
    Effect.gen(function*() {
      const reason = yield* reasonOf(
        EffectEnsforge.viemClient({ chainId: 999_999 }).pipe(Effect.provide(EffectEnsforge.layer({ chain: mainnet })))
      )

      assert.strictEqual(reason, "ChainNotConfigured")
    }))

  it("keeps CCIP-Read off for a viem client that has it off, unless asked otherwise", () => {
    const client = createPublicClient({ chain: mainnet, transport: http("http://127.0.0.1:1"), ccipRead: false })

    assert.isFalse(Ensforge.fromViem(client).config.ccipRead)
    assert.deepStrictEqual(Ensforge.fromViem(client, { ccipRead: {} }).config.ccipRead, { gatewayUrls: [] })
  })

  it("reads through a configured transport before the public RPC", () => {
    const transport = custom({ request: () => Promise.resolve("0x1") })
    const ens = Ensforge.make({
      chain: mainnet,
      transports: { [mainnet.id]: transport, [base.id]: transport },
      publicRpc: false
    })

    assert.strictEqual(Ensforge.viemClient(ens, { chainId: base.id }).transport.type, "custom")
  })

  it("inspects without its clients or signer", () => {
    const account = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
    const ens = Ensforge.make({ chain: mainnet, account })

    assert.deepStrictEqual(JSON.parse(JSON.stringify(ens)), {
      _id: "Ensforge",
      chain: { id: 1, name: "Ethereum" },
      deployment: "mainnet",
      account: account.address
    })
  })
})
