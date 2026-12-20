import { assert } from "@effect/vitest"
import { Abis, Roles, VerifiableProxy } from "@ensforge/contracts"
import { Name, PrimaryName, Records, Registration, Write } from "@ensforge/sdk/effect"
import { ChainClock } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Fiber from "effect/Fiber"
import { decodeFunctionData, encodeFunctionData, isAddressEqual, pad, zeroAddress } from "viem"

import { accounts } from "../../devnet/accounts.ts"
import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"
import { passingWaits, registrant } from "./registration.test-utils.ts"

const duration = Registration.years(1)

DevnetTest.layer(Mainnet)("Registration.register on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect(
      "registers through commit, wait and reveal, paying the quote",
      () =>
        Effect.gen(function*() {
          const { layer, signer } = yield* registrant()
          const name = "fresh-register.eth"
          const price = yield* Registration.getPrice({ name, duration }).pipe(Effect.provide(layer))

          const result = yield* passingWaits((onStep) =>
            Write.send(Registration.register({ names: name, duration }), { onStep })
          ).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name }).pipe(Effect.provide(layer))

          assert.strictEqual(state.owner, signer.address)
          assert.strictEqual(result.value.paid, price.total)
          assert.deepStrictEqual<unknown>(result.value.names, [{ name, tokenId: state.tokenId, expiry: state.expiry }])
          assert.deepStrictEqual(result.plan.steps.map((step) => step.id), ["commit", "register"])
        }),
      { meta: { cases: ["M:A14"] } }
    )

    it.effect("computes the commitment the registrar computes", () =>
      Effect.gen(function*() {
        const { l1 } = yield* registrant()
        const v2 = yield* v2Of(l1)
        const input = {
          name: "committed.eth",
          owner: accounts.alice.address,
          secret: pad("0x02", { size: 32 }),
          resolver: accounts.bob.address,
          duration,
          subregistry: accounts.carol.address,
          referrer: "0x1234"
        } as const

        const registrar = yield* l1.use((client) =>
          client.readContract({
            address: v2.contracts.ethRegistrar,
            abi: Abis.v2.ethRegistrar,
            functionName: "makeCommitment",
            args: [
              "committed",
              input.owner,
              input.secret,
              input.subregistry,
              input.resolver,
              duration,
              pad(input.referrer, { size: 32 })
            ]
          })
        )

        assert.strictEqual(Registration.makeCommitmentUnsafe(input), registrar)
      }))

    it.effect(
      "registers the normalized name when normalization changes the input, and says so",
      () =>
        Effect.gen(function*() {
          const { layer, signer } = yield* registrant()

          const plan = yield* Write.prepare(Registration.register({ names: "ＦＵＬＬ-Width.eth", duration }))
            .pipe(Effect.provide(layer))
          yield* passingWaits((onStep) => Write.send(plan, { onStep })).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name: "full-width.eth" }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(plan.warnings.map((warning) => warning.code), ["NAME_NORMALIZED"])
          assert.strictEqual(state.owner, signer.address)
        }),
      { meta: { cases: ["L33"] } }
    )

    it.effect(
      "waits for an earlier commitment that is not ready, and commits again once it expired",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* registrant()
          const options = { names: ["early-commit.eth", "late-commit.eth"], duration }
          const { value } = yield* Write.send(Registration.commit(options)).pipe(Effect.provide(layer))
          const pending = yield* Write.prepare(Registration.register({ ...options, secret: value.secret }))
            .pipe(Effect.provide(layer))

          const { maxCommitmentAge } = yield* Registration.getParameters().pipe(Effect.provide(layer))
          yield* ChainClock.advance(Mainnet, { seconds: Number(maxCommitmentAge) })
          const again = yield* Write.prepare(Registration.register({ ...options, secret: value.secret }))
            .pipe(Effect.provide(layer))
          yield* passingWaits((onStep) => Write.send(again, { onStep })).pipe(Effect.provide(layer))
          const owners = yield* Effect.forEach(options.names, (name) => Name.get({ name }).pipe(Effect.provide(layer)))

          assert.deepStrictEqual(pending.steps.map((step) => step.id), ["approve", "register"])
          assert.strictEqual(pending.steps[1]?.waitFor?.since, value.readyAt - 60n)
          assert.deepStrictEqual(again.steps.map((step) => step.id), ["commit", "register"])
          assert.deepStrictEqual(again.warnings.map((warning) => warning.code), [
            "COMMITMENT_RECOMMITTED",
            "COMMITMENT_RECOMMITTED"
          ])
          assert.deepStrictEqual(owners.map((state) => state.status), ["registered", "registered"])
        }),
      { meta: { cases: ["G21"] } }
    )

    it.effect(
      "refuses a second commit while the first is unexpired, saying when it is ready",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* registrant()
          const options = { names: "twice-commit.eth", duration }
          const { value } = yield* Write.send(Registration.commit(options)).pipe(Effect.provide(layer))

          const error = yield* Effect.flip(Write.prepare(Registration.commit({ ...options, secret: value.secret })))
            .pipe(Effect.provide(layer))

          assert.strictEqual(error._tag, "RegistrationError")
          assert.deepInclude(error.reason, {
            _tag: "CommitmentExists",
            commitment: value.commitments[0],
            readyAt: value.readyAt
          })
        }),
      { meta: { cases: ["G07"] } }
    )

    it.effect(
      "reports a commitment pending until its minimum age and expired at its maximum age",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* registrant()
          const { value } = yield* Write.send(Registration.commit({ names: "aging-commit.eth", duration }))
            .pipe(Effect.provide(layer))
          const [commitment] = value.commitments
          const { maxCommitmentAge, minCommitmentAge } = yield* Registration.getParameters().pipe(Effect.provide(layer))
          const committedAt = value.readyAt - minCommitmentAge
          const statusAt = (timestamp: bigint) =>
            ChainClock.warp(Mainnet, timestamp).pipe(
              Effect.andThen(Registration.getCommitmentStatus({ commitment: commitment ?? "0x" })),
              Effect.map(({ status }) => status),
              Effect.provide(layer)
            )

          const statuses = [
            yield* statusAt(committedAt + minCommitmentAge - 1n),
            yield* statusAt(committedAt + minCommitmentAge),
            yield* statusAt(committedAt + maxCommitmentAge - 1n),
            yield* statusAt(committedAt + maxCommitmentAge)
          ]

          assert.deepStrictEqual(statuses, ["pending", "ready", "ready", "expired"])
        }),
      { meta: { cases: ["G06"] } }
    )

    it.effect(
      "sets records, a primary name and a referrer while registering",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const v2 = yield* v2Of(l1)
          const name = "with-records.eth"
          const referrer = "0x1234"

          const result = yield* passingWaits((onStep) =>
            Write.send(
              Registration.register({
                names: name,
                duration,
                records: { texts: { url: "https://example.com" } },
                primaryName: true,
                referrer
              }),
              { onStep }
            )
          ).pipe(Effect.provide(layer))
          const url = yield* Records.getText({ name, key: "url" }).pipe(Effect.provide(layer))
          const eth = yield* Records.getAddress({ name, coin: "eth" }).pipe(Effect.provide(layer))
          const primary = yield* PrimaryName.get({ address: signer.address }).pipe(Effect.provide(layer))
          const register = result.plan.steps.find((step) => step.id === "register")?.calls
            .find((call) => isAddressEqual(call.to, v2.contracts.ethRegistrar))
          const { args } = decodeFunctionData({ abi: Abis.v2.ethRegistrar, data: register?.data ?? "0x" })

          assert.strictEqual(url, "https://example.com")
          assert.strictEqual(eth, signer.address)
          assert.strictEqual(primary, name)
          assert.strictEqual(args?.[7], pad(referrer, { size: 32 }))
        }),
      { meta: { cases: ["P26", "G25"] } }
    )

    it.effect(
      "registers several names in one plan, paying each name's price tier",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* registrant()
          const names = ["qzx.eth", "qzxw.eth", "qzxwv.eth", "🧑‍🚀.eth"]
          const prices = yield* Effect.forEach(names, (name) =>
            Registration.getPrice({ name, duration }).pipe(Effect.provide(layer)))

          const result = yield* passingWaits((onStep) =>
            Write.send(Registration.register({ names, duration }), { onStep })
          ).pipe(Effect.provide(layer))

          // The devnet's $640, $160 and $8 a year are per-second rates, so a 365-day year rounds above them.
          assert.deepStrictEqual(
            prices.map((price) =>
              price.base
            ),
            [640_000_005n, 160_000_009n, 8_000_021n, 640_000_005n]
          )
          assert.strictEqual(
            result.value.paid,
            prices.reduce((sum, price) => sum + price.total, 0n)
          )
          assert.deepStrictEqual(
            result.value.names.map((registered) => registered.name),
            names
          )
        }),
      { meta: { cases: ["G01", "M:C9"] } }
    )

    it.effect(
      "re-registers an expired name as a new token",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const fixture = yield* l1.fixtures.byId("v2.expired")
          const oldTokenId = BigInt(String(fixture.facts["tokenId"]))

          const result = yield* passingWaits((onStep) =>
            Write.send(Registration.register({ names: fixture.name, duration }), { onStep })
          ).pipe(Effect.provide(layer))
          const oldOwner = yield* l1.use((client) =>
            client.readContract({
              address: l1.ensV2.ethRegistry.address,
              abi: Abis.v2.permissionedRegistry,
              functionName: "latestOwnerOf",
              args: [oldTokenId]
            })
          )
          const state = yield* Name.get({ name: fixture.name }).pipe(Effect.provide(layer))

          assert.strictEqual(state.owner, signer.address)
          assert.notStrictEqual(result.value.names[0]?.tokenId, oldTokenId)
          assert.strictEqual(oldOwner, zeroAddress)
        }),
      { meta: { cases: ["O17", "M:A17"] } }
    )

    it.effect(
      "refuses an owner whose code rejects the token before the commit is sent",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const nonce = yield* l1.use((client) => client.getTransactionCount({ address: signer.address }))
          // A receiver that reverts on its own, and a contract with no ERC-1155 receiver hook.
          const owners = [l1.mocks.wallets.erc1155Rejecter.address, l1.ensV2.paymentTokens.usdc]

          const errors = yield* Effect.forEach(owners, (owner) =>
            Effect.flip(Write.send(Registration.register({ names: "rejecting-owner.eth", duration, owner }))).pipe(
              Effect.map((error) => [error._tag, error.reason._tag]),
              Effect.provide(layer)
            ))
          const after = yield* l1.use((client) =>
            client.getTransactionCount({ address: signer.address })
          )

          assert.deepStrictEqual(errors, [["ChainError", "ContractReverted"], ["InputError", "InvalidAddress"]])
          assert.strictEqual(after, nonce)
        }),
      { meta: { cases: ["G18", "A03"] } }
    )

    it.effect(
      "refuses to reveal once someone else registered the name, without the wallet",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* registrant()
          const rival = yield* registrant(accounts.bob)
          const options = { names: "contested.eth", duration }
          const { value } = yield* Write.send(Registration.commit(options)).pipe(Effect.provide(layer))
          yield* passingWaits((onStep) => Write.send(Registration.register(options), { onStep }))
            .pipe(Effect.provide(rival.layer))

          const error = yield* Effect.flip(Write.send(Registration.register({ ...options, secret: value.secret })))
            .pipe(Effect.provide(layer))

          assert.strictEqual(error._tag, "NameError")
          assert.strictEqual(error.reason._tag, "NameNotAvailable")
        }),
      { meta: { cases: ["G19"] } }
    )

    it.effect(
      "reveals in DAI a commitment made while quoting USDC",
      () =>
        Effect.gen(function*() {
          const { layer, signer } = yield* registrant()
          const options = { names: "dai-reveal.eth", duration }
          const { value } = yield* Write.send(Registration.commit({ ...options, paymentToken: "usdc" }))
            .pipe(Effect.provide(layer))
          yield* ChainClock.advance(Mainnet, "61 seconds")

          const result = yield* Write.send(
            Registration.register({ ...options, paymentToken: "dai", secret: value.secret })
          ).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name: "dai-reveal.eth" }).pipe(Effect.provide(layer))

          assert.deepStrictEqual(result.plan.steps.map((step) => step.id), ["approve", "register"])
          assert.strictEqual(state.owner, signer.address)
        }),
      { meta: { cases: ["G08"] } }
    )

    it.effect(
      "refuses a resolver and a subregistry without code before anything is sent",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* registrant()
          const options = { names: "no-code.eth", duration }

          const resolver = yield* Effect.flip(
            Write.prepare(Registration.register({ ...options, resolver: accounts.carol.address }))
          ).pipe(Effect.provide(layer))
          const subregistry = yield* Effect.flip(
            Write.prepare(Registration.register({ ...options, subregistry: accounts.carol.address }))
          ).pipe(Effect.provide(layer))

          assert.strictEqual(resolver.reason._tag, "ResolverNotDeployed")
          assert.strictEqual(subregistry.reason._tag, "RegistryNotFound")
        }),
      { meta: { cases: ["G22"] } }
    )

    it.effect(
      "refuses labels the oracle does not sell, before anything is sent",
      () =>
        Effect.gen(function*() {
          const { layer } = yield* registrant()

          const errors = yield* Effect.forEach(["ab.eth", "💩💩.eth", "たこ.eth", `${"a".repeat(256)}.eth`], (name) =>
            Effect.flip(Write.prepare(Registration.register({ names: name, duration }))).pipe(Effect.provide(layer)))

          assert.deepStrictEqual(
            errors.map((error) =>
              error.reason._tag
            ),
            ["InvalidName", "InvalidName", "InvalidName", "InvalidName"]
          )
        }),
      { meta: { cases: ["G02", "G03", "G04"] } }
    )

    it.effect(
      "deploys the signer's shared resolver once and reuses it for the next name",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const v2 = yield* v2Of(l1)

          const first = yield* passingWaits((onStep) =>
            Write.send(Registration.register({ names: "shared-one.eth", duration }), { onStep })
          ).pipe(Effect.provide(layer))
          const second = yield* passingWaits((onStep) =>
            Write.send(Registration.register({ names: "shared-two.eth", duration }), { onStep })
          ).pipe(Effect.provide(layer))
          const resolvers = yield* Effect.forEach(["shared-one.eth", "shared-two.eth"], (name) =>
            Name.get({ name }).pipe(Effect.map((state) => state.resolver), Effect.provide(layer)))

          assert.strictEqual(first.plan.deploys.length, 1)
          assert.deepStrictEqual(second.plan.deploys, [])
          assert.deepStrictEqual(resolvers, [first.plan.deploys[0]?.address, first.plan.deploys[0]?.address])
          assert.strictEqual(
            first.plan.deploys[0]?.address,
            VerifiableProxy.predictAddress({
              factory: v2.verifiableFactories.resolvers,
              deployer: signer.address,
              salt: VerifiableProxy.ownedResolverSalt(signer.address)
            })
          )
        }),
      { meta: { cases: ["G29"] } }
    )

    it.effect("reuses a shared resolver whose roles cannot be widened, with a warning", () =>
      Effect.gen(function*() {
        const { l1, layer, signer } = yield* registrant()
        const v2 = yield* v2Of(l1)
        const salt = VerifiableProxy.ownedResolverSalt(signer.address)
        // ensforge 1.1 deployed the shared resolver with the roles it knew, not the full mask.
        yield* l1.send({
          account: signer,
          to: v2.verifiableFactories.resolvers.address,
          data: encodeFunctionData({
            abi: Abis.v2.verifiableFactory,
            functionName: "deployProxy",
            args: [
              v2.implementations.permissionedResolver,
              salt,
              encodeFunctionData({
                abi: Abis.v2.permissionedResolver,
                functionName: "initialize",
                args: [[{ account: signer.address, roleBitmap: Roles.resolver.setText }], []]
              })
            ]
          })
        })

        const plan = yield* Write.prepare(Registration.register({ names: "partial-roles.eth", duration }))
          .pipe(Effect.provide(layer))

        assert.deepStrictEqual(plan.deploys, [])
        assert.deepStrictEqual(plan.warnings.map((warning) => warning.code), ["RESOLVER_ROLES_PARTIAL"])
      }), { meta: { cases: ["G29"] } })

    it.effect(
      "resumes a registration interrupted at its wait, and reveals",
      () =>
        Effect.gen(function*() {
          const { layer, signer } = yield* registrant()
          const plan = yield* Write.prepare(Registration.register({ names: "resumed.eth", duration }))
            .pipe(Effect.provide(layer))
          const waiting = yield* Deferred.make<void>()
          const fiber = yield* Effect.forkChild(
            Write.send(plan, {
              onStep: (event) => {
                if (event.status === "waiting") Deferred.doneUnsafe(waiting, Exit.void)
              }
            }).pipe(Effect.provide(layer))
          )
          // The send stops at the wait, as a closed tab would.
          yield* Deferred.await(waiting)
          yield* Fiber.interrupt(fiber)

          yield* passingWaits((onStep) => Write.resume({ id: plan.id }, { onStep })).pipe(Effect.provide(layer))
          const state = yield* Name.get({ name: "resumed.eth" }).pipe(Effect.provide(layer))

          assert.strictEqual(state.owner, signer.address)
        }),
      { meta: { cases: ["G20"] } }
    )
  })
})

// The deployment's ENSv2, which the Mainnet devnet always has.
const v2Of = (l1: Parameters<typeof toDeployment>[0]) => Effect.fromNullishOr(toDeployment(l1).v2).pipe(Effect.orDie)
