import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { Plan, type PrimaryName as Root } from "@ensforge/sdk"
import { PrimaryName, Write } from "@ensforge/sdk/effect"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import {
  type Abi,
  type Account,
  type Address,
  createWalletClient,
  custom,
  encodeFunctionData,
  type Hex,
  http,
  isAddressEqual,
  namehash,
  serializeErc6492Signature
} from "viem"
import { toAccount } from "viem/accounts"

import { accounts } from "../../devnet/accounts.ts"
import walletFactory from "../../devnet/artifacts/mocks/MockERC6492WalletFactory.json" with { type: "json" }
import mockOwnable from "../../devnet/artifacts/mocks/MockOwnable.json" with { type: "json" }
import mockWallet from "../../devnet/artifacts/mocks/MockSmartContractWallet.json" with { type: "json" }
import { factAddress } from "../../devnet/fixtures/Fixture.ts"
import { L2 } from "../../devnet/index.ts"
import { l2Client } from "../reads/reads.test-utils.ts"

const optimism = { chainId: 10 } as const

// Points `records.v1`, which alice owns, at `address` on OP Mainnet, and returns its name. Without an OP Mainnet
// address of its own, its default EVM address (bob's) applies there.
const pointRecordsName = Effect.fnUntraced(function*(address?: Address) {
  const l1 = yield* Devnet.chain(L2, "l1")
  const fixture = yield* l1.fixtures.byId("records.v1")
  if (address !== undefined) {
    yield* l1.send({
      account: accounts.alice,
      to: factAddress(fixture.facts, "resolver"),
      data: encodeFunctionData({
        abi: Abis.v1.publicResolver,
        functionName: "setAddr",
        args: [namehash(fixture.name), 0x8000_000an, address]
      })
    })
  }

  return fixture.name
})

// Signs EIP-191 messages only, as `account`'s key would for a smart account.
const messageSigner = (address: Address, signMessage: (message: { readonly raw: Hex }) => Promise<Hex>) =>
  toAccount({
    address,
    signMessage: ({ message }) => signMessage(message as { readonly raw: Hex }),
    signTransaction: () => Promise.reject(new Error("signs messages only")),
    signTypedData: () => Promise.reject(new Error("signs messages only"))
  })

DevnetTest.layer(L2)("PrimaryName.set and signClaim on the L2 devnet", (it) => {
  it.layer(DevnetTest.isolated(L2), { buildPerTest: true })((it) => {
    it.effect(
      "sets and clears the signer's L2 primary name on the L2, read back there and through Ethereum",
      () =>
        Effect.gen(function*() {
          const alice = accounts.alice.address
          const name = yield* pointRecordsName(alice)
          const signing = yield* l2Client({ client: { account: accounts.alice } })
          const ethereumOnly = yield* l2Client({ l1Only: true })
          const read = PrimaryName.get({ address: alice, coin: optimism })
          const readBoth = Effect.all([
            read.pipe(Effect.provide(signing.layer)),
            read.pipe(Effect.provide(ethereumOnly.layer))
          ])

          const plan = yield* Write.prepare(PrimaryName.set({ name, coin: optimism })).pipe(
            Effect.provide(signing.layer)
          )
          yield* Write.send(plan).pipe(Effect.provide(signing.layer))
          const set = yield* readBoth
          const refused = yield* Effect.flip(
            Write.prepare(PrimaryName.set({ name, address: accounts.bob.address, coin: optimism, verify: false }))
          ).pipe(Effect.provide(signing.layer))
          yield* Write.send(PrimaryName.set({ name: null, coin: optimism })).pipe(Effect.provide(signing.layer))
          const cleared = yield* readBoth

          assert.strictEqual(plan.chainId, optimism.chainId)
          assert.deepStrictEqual(set, [name, name])
          // The registrar names another address only for its Ownable owner.
          assert.deepStrictEqual([refused._tag, refused.reason._tag], ["AuthorizationError", "NotApproved"])
          assert.deepStrictEqual(cleared, [null, null])
        }),
      { meta: { cases: ["P33", "P38", "P25"] } }
    )

    it.effect(
      "relays claims signed by an account, an ERC-1271 smart account and a contract's Ownable owner",
      () =>
        Effect.gen(function*() {
          const op = yield* Devnet.chain(L2, "optimism")
          const relayer = yield* l2Client({ client: { account: accounts.carol } })
          const user = accounts.user
          const wallet = yield* op.deploy({
            label: "test.smartContractWallet",
            artifact: { abi: mockWallet.abi as Abi, bytecode: mockWallet.bytecode as Hex },
            args: [user.address]
          })
          const ownable = yield* op.deploy({
            label: "test.ownable",
            artifact: { abi: mockOwnable.abi as Abi, bytecode: mockOwnable.bytecode as Hex },
            args: [user.address]
          })
          const smartAccount = messageSigner(wallet.address, (message) => user.signMessage({ message }))

          // The signer's client reaches the L2 for the claim's clock only; it sends nothing there.
          const claimAndRead = Effect.fnUntraced(function*(account: Account, named: Address) {
            const signer = yield* l2Client({ client: { account } })
            const signed = yield* PrimaryName.signClaim({
              name: yield* pointRecordsName(),
              chainIds: [optimism.chainId],
              ...(isAddressEqual(named, account.address) ? {} : { address: named })
            }).pipe(Effect.provide(signer.layer))
            yield* Write.send(PrimaryName.set(signed)).pipe(Effect.provide(relayer.layer))

            return {
              signed,
              name: yield* PrimaryName.get({ address: named, coin: optimism }).pipe(Effect.provide(relayer.layer))
            }
          })

          const name = yield* pointRecordsName()
          // records.v1 has no OP Mainnet address: bob's comes from its default EVM address.
          const byAccount = yield* claimAndRead(accounts.bob, accounts.bob.address)
          yield* pointRecordsName(wallet.address)
          const bySmartAccount = yield* claimAndRead(smartAccount, wallet.address)
          yield* pointRecordsName(ownable.address)
          const byOwner = yield* claimAndRead(user, ownable.address)

          assert.deepStrictEqual([byAccount.name, bySmartAccount.name, byOwner.name], [name, name, name])
          assert.deepInclude(byAccount.signed.claim, { address: accounts.bob.address, name, chainIds: [10] })
          assert.isUndefined(byAccount.signed.claim.owner)
          assert.strictEqual(byOwner.signed.claim.owner, user.address)
        }),
      { meta: { cases: ["P34", "P35", "P36", "P21", "P09"] } }
    )

    it.effect(
      "relays a claim signed by a smart account not deployed yet (ERC-6492)",
      () =>
        Effect.gen(function*() {
          const op = yield* Devnet.chain(L2, "optimism")
          const relayer = yield* l2Client({ client: { account: accounts.carol } })
          const user = accounts.user
          const factory = yield* op.deploy({
            label: "test.erc6492WalletFactory",
            artifact: { abi: walletFactory.abi as Abi, bytecode: walletFactory.bytecode as Hex },
            args: []
          })
          const predicted = yield* op.use((client) =>
            client.readContract({
              address: factory.address,
              abi: walletFactory.abi as Abi,
              functionName: "predictAddress",
              args: [user.address]
            }) as Promise<Address>
          )
          const deployment = encodeFunctionData({
            abi: walletFactory.abi as Abi,
            functionName: "createWallet",
            args: [user.address]
          })
          const undeployed = messageSigner(predicted, (message) =>
            user.signMessage({ message }).then((signature) =>
              serializeErc6492Signature({ address: factory.address, data: deployment, signature })
            ))
          const name = yield* pointRecordsName(predicted)
          const signer = yield* l2Client({ client: { account: undeployed } })

          const signed = yield* PrimaryName.signClaim({ name, chainIds: [optimism.chainId] }).pipe(
            Effect.provide(signer.layer)
          )
          yield* Write.send(PrimaryName.set(signed)).pipe(Effect.provide(relayer.layer))
          const read = yield* PrimaryName.get({ address: predicted, coin: optimism }).pipe(
            Effect.provide(relayer.layer)
          )

          assert.strictEqual(read, name)
        }),
      { meta: { cases: ["P21"] } }
    )

    it.effect(
      "refuses tampered, expired, misdirected and too distant claims, and claims for names that do not resolve back",
      () =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(L2, "l1")
          const name = yield* pointRecordsName()
          const signer = yield* l2Client({ client: { account: accounts.bob } })
          const ethereumOnly = yield* l2Client({ l1Only: true, client: { account: accounts.bob } })
          const relayer = yield* l2Client({ client: { account: accounts.carol } })
          const relay = (options: Root.set.ClaimOptions) =>
            Effect.flip(Write.send(PrimaryName.set(options))).pipe(Effect.provide(relayer.layer))
          const sign = (options: Partial<Root.signClaim.Parameters>) =>
            PrimaryName.signClaim({ name, chainIds: [optimism.chainId], ...options })

          const signed = yield* sign({ expiresIn: 60n }).pipe(Effect.provide(signer.layer))
          const refusedInput = yield* Effect.all([
            Effect.flip(sign({ chainIds: [8453, 10] })),
            Effect.flip(sign({ chainIds: [] })),
            Effect.flip(sign({ expiresIn: 3601n }))
          ]).pipe(Effect.provide(signer.layer))
          const tampered = yield* relay({ ...signed, claim: { ...signed.claim, name: "other.eth" }, verify: false })
          const otherChain = yield* relay({ ...signed, coin: { chainId: 8453 } })
          yield* ChainClock.advance(L2, "2 minutes")
          const expired = yield* relay(signed)
          // Ethereum's clock is ahead of OP Mainnet's: a client that does not reach OP Mainnet counts the claim's hour
          // from Ethereum's, which the registrar refuses.
          yield* l1.use((client) =>
            client.request({ method: "evm_increaseTime", params: [600] } as never) as Promise<unknown>
          )
          yield* l1.mine()
          const ahead = yield* sign({}).pipe(Effect.provide(ethereumOnly.layer))
          const tooDistant = yield* relay(ahead)
          yield* pointRecordsName(accounts.alice.address)
          const mismatch = yield* Effect.flip(sign({})).pipe(Effect.provide(signer.layer))

          assert.deepStrictEqual(refusedInput.map((error) => [error._tag, error.reason._tag]), [
            ["InputError", "InvalidCoinType"],
            ["InputError", "InvalidCoinType"],
            ["InputError", "InvalidDuration"]
          ])
          assert.deepStrictEqual([tampered._tag, tampered.reason._tag, tampered.chainId], [
            "AuthorizationError",
            "SignatureInvalid",
            optimism.chainId
          ])
          assert.deepStrictEqual([otherChain._tag, otherChain.reason._tag], ["InputError", "InvalidCoinType"])
          assert.deepStrictEqual([expired._tag, expired.reason._tag], ["AuthorizationError", "SignatureExpired"])
          assert.deepStrictEqual([tooDistant._tag, tooDistant.reason._tag], ["InputError", "InvalidExpiry"])
          assert.deepStrictEqual([mismatch._tag, mismatch.reason._tag], ["ResolverError", "PrimaryNameMismatch"])
        }),
      { meta: { cases: ["P37", "P18", "P20", "P09"] } }
    )

    it.effect(
      "fails before sending for chains it cannot reach or that have no L2 reverse registrar",
      () =>
        Effect.gen(function*() {
          const name = yield* pointRecordsName()
          const ethereumOnly = yield* l2Client({ l1Only: true, client: { account: accounts.alice } })

          const errors = yield* Effect.all([
            Effect.flip(Write.prepare(PrimaryName.set({ name, coin: optimism }))),
            // Celo has no L2 reverse registrar.
            Effect.flip(Write.prepare(PrimaryName.set({ name, coin: { chainId: 42220 } }))),
            Effect.flip(PrimaryName.signClaim({ name, chainIds: [42220] }))
          ]).pipe(Effect.provide(ethereumOnly.layer))

          assert.deepStrictEqual(errors.map((error) => [error._tag, error.reason._tag]), [
            ["ConfigError", "ChainNotConfigured"],
            ["ConfigError", "UnsupportedOnDeployment"],
            ["ConfigError", "UnsupportedOnDeployment"]
          ])
        }),
      { meta: { cases: ["P39"] } }
    )

    it.effect("resumes a saved L2 plan on the L2", () =>
      Effect.gen(function*() {
        const op = yield* Devnet.chain(L2, "optimism")
        const alice = accounts.alice.address
        const name = yield* pointRecordsName(alice)
        const storage = Plan.memoryStorage()
        const node = http(op.rpcUrl)({ chain: op.chain, retryCount: 0 })
        // A wallet on OP Mainnet whose user rejects every transaction.
        const rejecting = createWalletClient({
          account: alice,
          chain: op.chain,
          transport: custom({
            request: ({ method, params }) =>
              method === "eth_sendTransaction"
                ? Promise.reject(Object.assign(new Error("User rejected the request."), { code: 4001 }))
                : node.request({ method, params })
          })
        })
        const rejected = yield* l2Client({ client: { wallet: rejecting, storage } })
        const signing = yield* l2Client({ client: { account: accounts.alice, storage } })

        const error = yield* Effect.flip(Write.send(PrimaryName.set({ name, coin: optimism }))).pipe(
          Effect.provide(rejected.layer)
        )
        const [saved] = yield* Write.listProgress().pipe(Effect.provide(signing.layer))
        const resumed = yield* Write.resume({ id: saved?.plan.id ?? "" }).pipe(Effect.provide(signing.layer))
        const read = yield* PrimaryName.get({ address: alice, coin: optimism }).pipe(Effect.provide(signing.layer))

        assert.deepStrictEqual([error._tag, error.reason._tag], ["WalletError", "UserRejected"])
        assert.strictEqual(resumed.plan.chainId, optimism.chainId)
        assert.strictEqual(resumed.receipts.at(-1)?.status, "success")
        assert.strictEqual(read, name)
      }), { meta: { cases: ["P40"] } })
  })
})
