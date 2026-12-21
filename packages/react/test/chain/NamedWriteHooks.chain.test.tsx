import { assert } from "@effect/vitest"
import {
  EnsforgeProvider,
  useCreateSubname,
  useMigrate,
  useRegister,
  useRenew,
  useSetPrimaryName,
  useSetRecords,
  useSetResolver,
  useSetTypedRecords,
  useSignClaim,
  useTransferName,
  type WriteResult
} from "@ensforge/react"
import { Plan, Registration, type Write } from "@ensforge/sdk"
import { Ensforge, PrimaryName, Records } from "@ensforge/sdk/effect"
import { Mainnet } from "@ensforge/sdk/test/devnet"
import { accounts } from "@ensforge/sdk/test/devnet/accounts"
import { ChainClock, Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import type { PrivateKeyAccount } from "viem/accounts"

import { renderHook } from "../hook.test-utils.tsx"
import { actUntil } from "../render.test-utils.ts"
import { mainnetClient } from "./client.test-utils.ts"

const duration = Registration.years(1)

// Renders `use` under a provider whose client signs as `account`, and sends `input` through it. Chain-time waits the
// send reports pass on the devnet's clock, so a registration's commitment age passes without sleeping. Resolves with
// the send's value and every step event of the hook.
const sendThrough = Effect.fnUntraced(function*<Input, A, E>(
  account: PrivateKeyAccount,
  use: () => WriteResult<Input, A, E>,
  input: Input
) {
  const { client } = yield* mainnetClient({ account, storage: Plan.memoryStorage(), pollingInterval: 50 })
  const hook = yield* renderHook(
    use,
    undefined,
    (children) => <EnsforgeProvider client={client}>{children}</EnsforgeProvider>
  )
  const waits = yield* Queue.unbounded<bigint>()
  const mover = yield* Effect.forkChild(
    Effect.forever(
      Effect.flatMap(Queue.take(waits), (seconds) => ChainClock.advance(Mainnet, { seconds: Number(seconds) }))
    )
  )

  const value = yield* actUntil(Effect.tryPromise(() =>
    hook.current().sendAsync(input, {
      onStep: (event) => {
        if (event.status === "waiting" && event.step.waitFor !== undefined) {
          Queue.offerUnsafe(waits, event.step.waitFor.seconds)
        }
      }
    })
  ))
  yield* Fiber.interrupt(mover)
  const { steps } = yield* hook.until((result) => result.status === "success")

  return { value, steps }
})

// The account a registration pays from, holding both payment tokens.
const payer = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Mainnet, "l1")
  const signer = yield* DevnetTest.TestAccount
  const { dai, usdc } = l1.ensV2.paymentTokens
  yield* l1.fund({ address: signer.address, tokens: { [usdc]: 10n ** 30n, [dai]: 10n ** 30n } })

  return signer
})

const operationOf = (sent: { readonly value: Write.Write.Result<unknown> }) => sent.value.plan.operation

DevnetTest.layer(Mainnet)("named write hooks on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("useSetRecords sends Records.set", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("records.v1")

        const sent = yield* sendThrough(accounts.alice, useSetRecords, {
          name,
          texts: { url: "https://named.example" }
        })

        assert.strictEqual(operationOf(sent), "Records.set")
      }))

    it.effect("useSetTypedRecords sends the schema's records encoded", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("records.v1")
        const Profile = Records.schema({ texts: { "com.example.level": Schema.FiniteFromString } })

        const sent = yield* sendThrough(accounts.alice, () => useSetTypedRecords(Profile), {
          name,
          records: { texts: { "com.example.level": 3 } }
        })
        const { client } = yield* mainnetClient()
        const text = yield* Records.getText({ name, key: "com.example.level" }).pipe(
          Effect.provideService(Ensforge.Ensforge, client)
        )

        assert.strictEqual(operationOf(sent), "Records.set")
        assert.strictEqual(text, "3")
      }), { meta: { cases: ["K46"] } })

    it.effect("useSetResolver sends Resolver.set", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("records.v1")

        const sent = yield* sendThrough(accounts.alice, useSetResolver, { name, resolver: null })

        assert.strictEqual(operationOf(sent), "Resolver.set")
      }))

    it.effect("useSetPrimaryName sends PrimaryName.set", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("records.v1")

        const sent = yield* sendThrough(accounts.alice, useSetPrimaryName, { name })

        assert.strictEqual(operationOf(sent), "PrimaryName.set")
      }))

    it.effect("useRegister sends Registration.register, waiting out the commitment age in a step", () =>
      Effect.gen(function*() {
        const signer = yield* payer

        const sent = yield* sendThrough(signer, useRegister, { names: "named-hooks.eth", duration })

        assert.strictEqual(operationOf(sent), "Registration.register")
        assert.deepStrictEqual(sent.value.value.names.map((entry) => entry.name), ["named-hooks.eth"])
        assert.deepStrictEqual(
          sent.steps.filter((event) => event.status === "waiting").map((event) => event.step.id),
          ["register"]
        )
      }))

    it.effect("useRenew sends Registration.renew", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const signer = yield* payer
        const { name } = yield* l1.fixtures.byId("v2.grace")

        const sent = yield* sendThrough(signer, useRenew, { names: name, duration })

        assert.strictEqual(operationOf(sent), "Registration.renew")
      }))

    it.effect("useTransferName sends Name.transfer", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("v2.registered")

        const sent = yield* sendThrough(accounts.alice, useTransferName, { name, to: accounts.bob.address })

        assert.strictEqual(operationOf(sent), "Name.transfer")
      }))

    it.effect("useCreateSubname sends Subname.create", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { facts } = yield* l1.fixtures.byId("v1.subname")

        const sent = yield* sendThrough(accounts.alice, useCreateSubname, {
          name: `named.${String(facts["parent"])}`,
          resolver: null
        })

        assert.strictEqual(operationOf(sent), "Subname.create")
      }))

    it.effect("useMigrate sends Migration.migrate", () =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")
        const { name } = yield* l1.fixtures.byId("v2.reserved")

        const sent = yield* sendThrough(accounts.alice, useMigrate, { names: name, resolver: "keep" })

        assert.strictEqual(operationOf(sent), "Migration.migrate")
      }))
  })

  it.effect("useSignClaim returns the claim PrimaryName.signClaim signs", () =>
    Effect.gen(function*() {
      const l1 = yield* Devnet.chain(Mainnet, "l1")
      const { client } = yield* mainnetClient({ account: accounts.alice })
      const { name } = yield* l1.fixtures.byId("records.v1")
      const parameters = { name, chainIds: [10], verify: false }
      const hook = yield* renderHook(
        useSignClaim,
        undefined,
        (children) => <EnsforgeProvider client={client}>{children}</EnsforgeProvider>
      )

      const signed = yield* actUntil(Effect.tryPromise(() => hook.current().sendAsync(parameters)))
      const expected = yield* PrimaryName.signClaim(parameters).pipe(Effect.provideService(Ensforge.Ensforge, client))

      assert.deepStrictEqual(signed, expected)
    }))
})
