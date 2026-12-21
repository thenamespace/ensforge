import { assert, layer } from "@effect/vitest"
import { Deployments } from "@ensforge/contracts"
import { Ensforge, Name, PrimaryName, Records, Resolver, Subname, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, http, parseAbi } from "viem"
import { readContract } from "viem/actions"
import { baseSepolia, sepolia } from "viem/chains"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, rpcUrl } from "./live.test-utils.ts"

const signer = accountOf("base")
const basenames = Deployments.namespaces.basenames.testnet
const stranger = "0x000000000000000000000000000000000000dEaD" as const

// A client that reaches Sepolia only: L2 names are read through their Ethereum resolvers and CCIP-Read.
const sepoliaOnly = Ensforge.layer({
  chain: sepolia,
  transports: { [sepolia.id]: http(rpcUrl("ENSFORGE_SEPOLIA_RPC_URL")) },
  publicRpc: false
})

// Basenames' UpgradeableRegistrarController on Base Sepolia: the newest `ControllerAdded` of the testnet BaseRegistrar
// (block 29896051), the one Basenames registered through in December 2026. `@ensforge/contracts` has no Basenames
// controller, so its two functions are declared here; the struct is the one its `register` transactions carry.
const controller = "0x82c858CDF64b3D893Fe54962680edFDDC37e94C8"
const controllerAbi = parseAbi([
  "function registerPrice(string name, uint256 duration) view returns (uint256)",
  "function register((string name, address owner, uint256 duration, address resolver, bytes[] data, bool reverseRecord, uint256[] coinTypes, uint256 signatureExpiry, bytes signature) request) payable"
])
const year = 31_536_000n

// Existing names, found on 2026-12-21 from Base Sepolia and Sepolia logs:
// - a Basename from the testnet BaseRegistrar's `NameRegistered` log at block 73993502, registered with an address
//   record until 2027-12;
// - a Durin name from the `SubnodeCreated` logs of the L2 registry that Durin's L1Resolver `L2RegistrySet` names for
//   `cryptchat.eth`;
// - a Namespace parent from the NodeRegistryResolver's `NodeSet` logs whose Sepolia resolver is Namespace's current
//   hybrid resolver, routed to Base Sepolia. Its registry holds no subnames yet.
const basename = {
  name: "toukenize-kantei.basetest.eth",
  owner: "0xCc51CA61E52488d1F710F81F940C84ed58E6dF34",
  address: "0xbdc3F8E7AdF1EB512C1C7ff218791cE6cDa46f0f"
} as const
const durinName = {
  name: "robot1.cryptchat.eth",
  owner: "0xd28B789479d299E6ffc41b29eAC63a7ec0Fe563F",
  registry: "0x09206362Cb4ab64B7d97999e7b77D28a7D78db2e"
} as const
const namespaceParent = {
  name: "namespace-sdk.eth",
  owner: "0x1D84ad46F1ec91b4Bb3208F645aD2fA7aBEc19f8",
  registry: "0x03a29198FdAe80E2df1850ea9030bF4682C38Ceb"
} as const

layer(liveClient("base"), { excludeTestServices: true })("Base Sepolia names", (it) => {
  it.effect("reads a Basename on Base Sepolia, and places it there from Sepolia alone", () =>
    Effect.gen(function*() {
      const state = yield* Name.get({ name: basename.name })
      const address = yield* Records.getAddress({ name: basename.name, strict: true })
      const location = yield* Name.getLocation({ name: basename.name }).pipe(Effect.provide(sepoliaOnly))

      assert.deepInclude(state, {
        kind: "l2",
        status: "registered",
        chainId: baseSepolia.id,
        owner: basename.owner,
        registry: basenames.contracts.registry
      })
      assert.strictEqual(address, basename.address)
      assert.deepStrictEqual(location, {
        kind: "l2",
        id: "basenames",
        parent: "basetest.eth",
        chainId: baseSepolia.id,
        registry: basenames.contracts.registry
      })
    }))

  it.effect("registers a Basename with Base Sepolia ETH, then sets its records and Base Sepolia primary name", () =>
    Effect.gen(function*() {
      const name = `${label("base", "bn")}.basetest.eth`
      const l2 = yield* Ensforge.viemClient({ chainId: baseSepolia.id })
      const price = yield* Effect.tryPromise(() =>
        readContract(l2, {
          address: controller,
          abi: controllerAbi,
          functionName: "registerPrice",
          args: [name.split(".")[0] ?? "", year]
        })
      )

      yield* Write.send(Write.fromCalls({
        chainId: baseSepolia.id,
        operation: "Live.registerBasename",
        calls: [{
          to: controller,
          value: price,
          data: encodeFunctionData({
            abi: controllerAbi,
            functionName: "register",
            args: [{
              name: name.split(".")[0] ?? "",
              owner: signer.address,
              duration: year,
              resolver: basenames.contracts.resolver,
              data: [],
              reverseRecord: false,
              coinTypes: [],
              signatureExpiry: 0n,
              signature: "0x"
            }]
          })
        }]
      }))
      const records = yield* Write.send(Records.set({
        name,
        texts: { url: "https://ensforge.live" },
        addresses: { [String(0x8000_0000 + baseSepolia.id)]: signer.address }
      }))
      const primary = yield* Write.send(PrimaryName.set({ name, coin: { chainId: baseSepolia.id } }))
      const state = yield* Name.get({ name })
      const read = yield* Records.get({ name, texts: ["url"] })
      const named = yield* PrimaryName.get({ address: signer.address, coin: { chainId: baseSepolia.id } })

      assert.strictEqual(records.plan.chainId, baseSepolia.id)
      assert.strictEqual(primary.plan.chainId, baseSepolia.id)
      assert.deepInclude(state, { kind: "l2", status: "registered", owner: signer.address })
      assert.strictEqual(read.texts.url, "https://ensforge.live")
      assert.strictEqual(named, name)
    }))

  it.effect("reads a Durin name on Base Sepolia directly and through Durin's Sepolia resolver", () =>
    Effect.gen(function*() {
      const state = yield* Name.get({ name: durinName.name })
      const direct = yield* Records.getAddress({ name: durinName.name, strict: true })
      const throughSepolia = yield* Records.getAddress({ name: durinName.name }).pipe(Effect.provide(sepoliaOnly))

      assert.deepInclude(state, { kind: "l2", status: "registered", owner: durinName.owner, chainId: baseSepolia.id })
      assert.deepStrictEqual(state.location, {
        kind: "l2",
        id: "durin",
        parent: "cryptchat.eth",
        chainId: baseSepolia.id,
        registry: durinName.registry
      })
      assert.strictEqual(direct, durinName.owner)
      assert.strictEqual(throughSepolia, durinName.owner)
    }))

  it.effect("places a Namespace name on Base Sepolia through the hybrid resolver, finding its registry there", () =>
    Effect.gen(function*() {
      const name = `anything.${namespaceParent.name}`

      const located = yield* Name.getLocation({ name })
      const fromSepolia = yield* Name.getLocation({ name }).pipe(Effect.provide(sepoliaOnly))
      const state = yield* Name.get({ name })

      assert.deepStrictEqual(located, {
        kind: "l2",
        id: "namespace",
        chainId: baseSepolia.id,
        parent: namespaceParent.name,
        registry: namespaceParent.registry
      })
      // Without Base Sepolia the registry stays unknown.
      assert.deepInclude(fromSepolia, { kind: "l2", id: "namespace", chainId: baseSepolia.id, registry: null })
      assert.deepInclude(state, { kind: "l2", status: "available", owner: null })
    }))

  it.effect("refuses writes to other owners' Basename, Durin and Namespace names before sending", () =>
    Effect.gen(function*() {
      const basenameTransfer = yield* Effect.flip(Write.prepare(Name.transfer({ name: basename.name, to: stranger })))
      const durinTransfer = yield* Effect.flip(Write.prepare(Name.transfer({ name: durinName.name, to: stranger })))
      const durinSubname = yield* Effect.flip(Write.prepare(Subname.create({ name: `x.${durinName.name}` })))
      const durinResolver = yield* Effect.flip(Write.prepare(Resolver.set({ name: durinName.name, resolver: null })))
      const namespaceSubname = yield* Effect.flip(
        Write.prepare(Subname.create({ name: `${label("base", "ns")}.${namespaceParent.name}` }))
      )

      assert.deepInclude(basenameTransfer.reason, { _tag: "NotOwner", owner: basename.owner })
      assert.deepInclude(durinTransfer.reason, { _tag: "NotOwner", owner: durinName.owner })
      assert.deepInclude(durinSubname.reason, { _tag: "NameExternal", chainId: baseSepolia.id })
      assert.deepInclude(durinResolver.reason, { _tag: "NameExternal", chainId: baseSepolia.id })
      assert.deepInclude(namespaceSubname.reason, { _tag: "NotOwner", owner: namespaceParent.owner })
    }))
})
