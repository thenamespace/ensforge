import { assert } from "@effect/vitest"
import {
  EnsforgeProvider,
  PrimaryNameReads,
  RecordsReads,
  useCreateSubname,
  usePrepare,
  useRead,
  useSetPrimaryName,
  useSetRecords
} from "@ensforge/react"
import { Plan, Records } from "@ensforge/sdk"
import { Accounts } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import type * as React from "react"
import type { PrivateKeyAccount } from "viem/accounts"

import { renderHook } from "../hook.test-utils.tsx"
import { actUntil } from "../render.test-utils.ts"
import { mainnetClient } from "./client.test-utils.ts"

// A provider whose client signs as `account` on the devnet's L1.
const signingAs = Effect.fnUntraced(function*(account: PrivateKeyAccount) {
  const { client, l1 } = yield* mainnetClient({ account, storage: Plan.memoryStorage() })

  return { l1, wrap: (children: React.ReactNode) => <EnsforgeProvider client={client}>{children}</EnsforgeProvider> }
})

DevnetTest.layer(Mainnet)("write hooks on the Mainnet devnet", (it) => {
  it.effect("plans a write for review, and fails it for an account without permission", () =>
    Effect.gen(function*() {
      const owner = yield* signingAs(Accounts.alice)
      const stranger = yield* signingAs(Accounts.carol)
      const { name } = yield* owner.l1.fixtures.byId("records.v1")
      const write = Records.set({ name, texts: { url: "https://review.example" } })

      const planned = yield* renderHook(() => usePrepare(write), undefined, owner.wrap)
      const refused = yield* renderHook(() => usePrepare(write), undefined, stranger.wrap)
      const plan = yield* planned.until((result) => result.status !== "loading")
      const error = yield* refused.until((result) => result.status !== "loading")

      assert.strictEqual(plan.data?.operation, "Records.set")
      assert.strictEqual(plan.data?.account, Accounts.alice.address)
      assert.strictEqual(error.error?._tag, "AuthorizationError")
    }))

  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("sets records, and reads of the name show them without a manual refresh", () =>
      Effect.gen(function*() {
        const { l1, wrap } = yield* signingAs(Accounts.alice)
        const { name } = yield* l1.fixtures.byId("records.v1")
        const hook = yield* renderHook(
          () => ({ write: useSetRecords(), url: useRead(RecordsReads.getText, { name, key: "url" }) }),
          undefined,
          wrap
        )
        const before = yield* hook.until(({ url }) => url.status === "success")

        yield* actUntil(Effect.sync(() => hook.current().write.send({ name, texts: { url: "https://hooks.example" } })))
        const after = yield* hook.until(({ url }) => url.data === "https://hooks.example")

        assert.notStrictEqual(before.url.data, "https://hooks.example")
        assert.strictEqual(after.write.status, "success")
        assert.deepStrictEqual(after.write.steps.map((event) => event.status).at(-1), "confirmed")
      }))

    it.effect("plans records again once the subname they wait for is created", () =>
      Effect.gen(function*() {
        const { l1, wrap } = yield* signingAs(Accounts.alice)
        const { name: parent } = yield* l1.fixtures.byId("records.v1")
        const name = `later.${parent}`
        const hook = yield* renderHook(
          () => ({
            create: useCreateSubname(),
            plan: usePrepare(Records.set({ name, texts: { url: "https://later.example" } }))
          }),
          undefined,
          wrap
        )
        const before = yield* hook.until(({ plan }) => plan.status === "error")

        yield* actUntil(Effect.sync(() => hook.current().create.send({ name })))
        const after = yield* hook.until(({ plan }) => plan.status === "success")

        assert.strictEqual(before.plan.error?._tag, "NameError")
        assert.deepStrictEqual(after.plan.data?.touches?.names, [name])
      }))

    it.effect("sets the signer's primary name, and the signer's primary name read shows it", () =>
      Effect.gen(function*() {
        const { l1, wrap } = yield* signingAs(Accounts.alice)
        // Alice's own name: its ETH address is hers, so it verifies.
        const { name } = yield* l1.fixtures.byId("records.v1")
        const hook = yield* renderHook(
          () => ({
            write: useSetPrimaryName(),
            primary: useRead(PrimaryNameReads.get, { address: Accounts.alice.address })
          }),
          undefined,
          wrap
        )
        const before = yield* hook.until(({ primary }) => primary.status === "success")

        yield* actUntil(Effect.sync(() => hook.current().write.send({ name })))
        const after = yield* hook.until(({ primary }) => primary.data === name)

        assert.notStrictEqual(before.primary.data, name)
        assert.strictEqual(after.write.status, "success")
      }))
  })
})
