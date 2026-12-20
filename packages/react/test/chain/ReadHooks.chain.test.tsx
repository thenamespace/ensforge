import { RegistryContext } from "@effect/atom-react/RegistryContext"
import { assert } from "@effect/vitest"
import { EnsforgeProvider, RecordsReads, useInvalidate, useRead, useSuspenseRead } from "@ensforge/react"
import { readAtom } from "@ensforge/react/internal/readAtom"
import { Ensforge as EnsforgeService, Records, Write } from "@ensforge/sdk/effect"
import { Mainnet } from "@ensforge/sdk/test/devnet"
import { accounts } from "@ensforge/sdk/test/devnet/accounts"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as AtomRegistry from "effect/reactivity/AtomRegistry"
import * as React from "react"

import { renderHook } from "../hook.test-utils.tsx"
import { actUntil } from "../render.test-utils.ts"
import { mainnetClient } from "./client.test-utils.ts"

DevnetTest.layer(Mainnet)("Read hooks on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect("reads a seeded name's text, and reads it again once invalidated after an outside write", () =>
      Effect.gen(function*() {
        const { client, l1 } = yield* mainnetClient({ account: accounts.bob })
        const { name } = yield* l1.fixtures.byId("records.v2")
        const hook = yield* renderHook(
          () => ({ url: useRead(RecordsReads.getText, { name, key: "url" }), invalidate: useInvalidate() }),
          undefined,
          (children) => <EnsforgeProvider client={client}>{children}</EnsforgeProvider>
        )
        const seeded = yield* hook.until(({ url }) => url.status === "success")

        // A write ensforge's hooks did not send: the cached read keeps its answer until invalidated.
        yield* Write.send(Records.set({ name, texts: { url: "https://changed.example" } })).pipe(
          Effect.provide(Layer.succeed(EnsforgeService.Ensforge, client))
        )
        hook.current().invalidate({ names: [name] })
        const changed = yield* hook.until(({ url }) => url.data === "https://changed.example")

        assert.strictEqual(seeded.url.data, "https://ensforge.com")
        assert.strictEqual(changed.url.data, "https://changed.example")
      }))

    it.effect("suspends until a seeded name's text is read", () =>
      Effect.gen(function*() {
        const { client, l1 } = yield* mainnetClient()
        const { name } = yield* l1.fixtures.byId("records.v2")
        const registry = AtomRegistry.make()
        const hook = yield* renderHook(
          () => useSuspenseRead(RecordsReads.getText, { name, key: "url" }),
          undefined,
          (children) => (
            <RegistryContext.Provider value={registry}>
              <EnsforgeProvider client={client} registry={false}>
                <React.Suspense fallback="loading">{children}</React.Suspense>
              </EnsforgeProvider>
            </RegistryContext.Provider>
          )
        )

        // React renders a suspended tree again only once `act` ends, so the test waits for the read, not the render.
        yield* actUntil(
          AtomRegistry.getResult(
            registry,
            readAtom(client, RecordsReads.getText, { name, key: "url" }, {}, { retryFailures: false })
          )
        )

        assert.strictEqual(hook.current().data, "https://ensforge.com")
      }))
  })
})
