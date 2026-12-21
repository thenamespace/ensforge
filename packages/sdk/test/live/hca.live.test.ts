import { assert, layer } from "@effect/vitest"
import { Abis, Deployments, VerifiableProxy } from "@ensforge/contracts"
import { Ensforge, Hca, HcaExecutor, HcaGovernance, Name, Records, Registration, Write } from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress, parseAbi, parseEther, zeroAddress } from "viem"
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts"
import { readContract } from "viem/actions"

import { accountOf } from "./accounts.test-utils.ts"
import { label, liveClient, minDuration, paymentTokens } from "./live.test-utils.ts"

const signer = accountOf("hca")
const sepoliaHca = Deployments.sepolia.v2.hca
const pimlicoKey = process.env["ENSFORGE_PIMLICO_API_KEY"] ?? ""
const deposit = parseEther("0.002")
// Ten mock USDC: the 28-day registration costs far less.
const usdc = 10n * 10n ** 6n
const url = (suffix: string) => `https://${suffix}.hca.live.example`
const name = () => `${label("hca", "routed")}.eth`

const usdcOf = (address: `0x${string}`) =>
  Effect.flatMap(
    Ensforge.viemClient(),
    (client) =>
      Effect.tryPromise(() =>
        readContract(client, {
          address: paymentTokens.usdc,
          abi: Abis.shared.erc20,
          functionName: "balanceOf",
          args: [address]
        })
      )
  )

const text = (name: string) => Effect.map(Records.get({ name, texts: ["url"] }), ({ texts }) => texts.url)

layer(liveClient("hca"), { excludeTestServices: true })("Hca on Sepolia", (it) => {
  it.effect("predicts the signer's HCA, and reads an owner's undeployed HCA without problems", () =>
    Effect.gen(function*() {
      const stranger = privateKeyToAccount(generatePrivateKey()).address

      const predicted = yield* Hca.predictAddress()
      const own = yield* Hca.get()
      const undeployed = yield* Hca.get({ owner: stranger })

      assert.strictEqual(own.address, predicted)
      assert.strictEqual(undeployed.address, yield* Hca.predictAddress({ owner: stranger }))
      assert.deepInclude(undeployed, {
        owner: stranger,
        deployed: false,
        implementation: null,
        sessionNonce: 0n,
        upgradeSet: sepoliaHca.upgradeSet,
        problems: []
      })
    }))

  it.effect("deploys the signer's HCA at the predicted address, which then verifies", () =>
    Effect.gen(function*() {
      const predicted = yield* Hca.predictAddress()

      const deployed = yield* Write.send(Hca.deploy())
      const verified = yield* Hca.verify()

      assert.strictEqual(deployed.value.address, predicted)
      assert.deepInclude(verified, {
        address: predicted,
        owner: signer.address,
        deployed: true,
        authorizedOwner: signer.address,
        implementation: getAddress(sepoliaHca.standaloneImplementation),
        problems: []
      })
    }))

  it.effect("executes calls from the HCA with HcaExecutor.owner", () =>
    Effect.gen(function*() {
      const hca = yield* Hca.predictAddress()
      const before = yield* usdcOf(hca)

      const sent = yield* Write.send(
        Hca.execute({
          calls: [{
            to: paymentTokens.usdc,
            data: encodeFunctionData({
              abi: parseAbi(["function mint(address to, uint256 amount)"]),
              functionName: "mint",
              args: [hca, usdc]
            }),
            value: 0n
          }]
        }),
        { via: Hca.route({ executors: [HcaExecutor.owner()] }) }
      )
      const after = yield* usdcOf(hca)

      assert.strictEqual(sent.plan.account, hca)
      assert.strictEqual(after - before, usdc)
    }))

  it.effect("registers through Hca.route with the HCA's shared resolver, and writes its records as the HCA", () =>
    Effect.gen(function*() {
      const hca = yield* Hca.predictAddress()
      const shared = VerifiableProxy.predictAddress({
        factory: Deployments.sepolia.v2.verifiableFactories.resolvers,
        deployer: hca,
        salt: VerifiableProxy.ownedResolverSalt(hca)
      })

      const registered = yield* Write.send(
        Registration.register({
          names: name(),
          duration: minDuration,
          resolver: "owned",
          records: { texts: { url: url("registered") } }
        }),
        { via: Hca.route() }
      )
      const state = yield* Name.get({ name: name() })
      const registeredUrl = yield* text(name())
      const routed = yield* Write.send(Records.set({ name: name(), texts: { url: url("owner") } }), {
        via: Hca.route()
      })
      const routedUrl = yield* text(name())

      assert.strictEqual(registered.plan.account, hca)
      assert.deepInclude(state, { owner: signer.address, resolver: shared })
      assert.strictEqual(registeredUrl, url("registered"))
      assert.strictEqual(routed.plan.account, hca)
      assert.strictEqual(routedUrl, url("owner"))
    }))

  it.effect("adds to the HCA's EntryPoint deposit", () =>
    Effect.gen(function*() {
      const before = yield* Hca.getDeposit()

      yield* Write.send(Hca.addDeposit({ amount: deposit }))
      const after = yield* Hca.getDeposit()

      assert.strictEqual(after - before, deposit)
    }))

  it.effect.skipIf(pimlicoKey === "")(
    "sends a record write as a UserOperation through Pimlico, paid from the deposit",
    () =>
      Effect.gen(function*() {
        const before = yield* Hca.getDeposit()

        const sent = yield* Write.send(Records.set({ name: name(), texts: { url: url("pimlico") } }), {
          via: Hca.route({ executors: [HcaExecutor.pimlico({ apiKey: pimlicoKey })] })
        })
        const after = yield* Hca.getDeposit()

        assert.lengthOf(sent.hashes, 1)
        assert.strictEqual(yield* text(name()), url("pimlico"))
        assert.isTrue(after < before)
      })
  )

  it.effect("withdraws the whole deposit to the owner", () =>
    Effect.gen(function*() {
      const amount = yield* Hca.getDeposit()

      const withdrawn = yield* Write.send(Hca.withdrawDeposit({ to: signer.address, amount }))
      const left = yield* Hca.getDeposit()

      assert.deepStrictEqual(withdrawn.plan.deploys, [])
      assert.strictEqual(left, 0n)
    }))

  it.effect("refuses an upgrade to the running or an unapproved implementation before sending", () =>
    Effect.gen(function*() {
      const current = getAddress(sepoliaHca.standaloneImplementation)
      // A contract the upgrade set never approved, with no `canUpgradeFrom`.
      const unapproved = paymentTokens.usdc

      const same = yield* Hca.getUpgrade({ implementation: current })
      const notApproved = yield* Hca.getUpgrade({ implementation: unapproved })
      const refused = yield* Effect.flip(Write.prepare(Hca.upgrade({ implementation: current })))
      const refusedUnapproved = yield* Effect.flip(Write.prepare(Hca.upgrade({ implementation: unapproved })))

      assert.deepStrictEqual(same, { allowed: false, current, reason: "same" })
      assert.deepStrictEqual(notApproved, { allowed: false, current, reason: "not-approved" })
      assert.deepInclude(refused.reason, { _tag: "HcaUpgradeNotAllowed", reason: "same" })
      assert.deepInclude(refusedUnapproved.reason, { _tag: "HcaUpgradeNotAllowed", reason: "not-approved" })
    }))

  it.effect("reads an implementation address without code as not approved", () =>
    Effect.gen(function*() {
      const current = getAddress(sepoliaHca.standaloneImplementation)
      const empty = privateKeyToAccount(generatePrivateKey()).address

      const upgrade = yield* Hca.getUpgrade({ implementation: empty })

      assert.deepStrictEqual(upgrade, { allowed: false, current, reason: "not-approved" })
    }))

  it.effect("reads HCA governance, and refuses every governance write from an account without a role", () =>
    Effect.gen(function*() {
      const implementation = getAddress(sepoliaHca.standaloneImplementation)

      const governance = yield* HcaGovernance.get({ implementation })
      const refusals = yield* Effect.forEach(
        [
          HcaGovernance.setDeploymentApproval({ implementation, approved: false }),
          HcaGovernance.setUpgradeApproval({ implementation, approved: !governance.upgradeApproved }),
          HcaGovernance.grantRoles({ grantee: signer.address, roles: ["approve"] }),
          HcaGovernance.revokeRoles({ holder: governance.owner, roles: ["approve"] }),
          HcaGovernance.transfer({ newOwner: signer.address }),
          HcaGovernance.renounce()
        ],
        (write) => Effect.flip(Write.prepare(write))
      )

      assert.deepInclude(governance, { upgradeSet: sepoliaHca.upgradeSet, deploymentApproved: true })
      assert.notStrictEqual(governance.owner, zeroAddress)
      assert.deepStrictEqual(refusals.map((error) => [error._tag, error.reason._tag]), [
        ["AuthorizationError", "NotOwner"],
        ["AuthorizationError", "MissingRoles"],
        ["AuthorizationError", "CannotGrantRoles"],
        ["AuthorizationError", "CannotGrantRoles"],
        ["AuthorizationError", "NotOwner"],
        ["AuthorizationError", "NotOwner"]
      ])
    }))
})
