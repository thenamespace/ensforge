import { assert } from "@effect/vitest"
import { EnsforgeProvider, IndexerReads, useCreateSubname, useRead, useSubnames } from "@ensforge/react"
import { Ensforge, IndexerBigname, Plan } from "@ensforge/sdk"
import { accounts } from "@ensforge/sdk/test/devnet/accounts"
import { toDeployment } from "@ensforge/sdk/test/devnet/deployment"
import { Bigname } from "@ensforge/sdk/test/services/Bigname"
import { Indexed } from "@ensforge/sdk/test/services/devnet"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import type * as React from "react"
import { type Address, http, isAddressEqual } from "viem"

import { renderHook } from "../hook.test-utils.tsx"
import { actUntil } from "../render.test-utils.ts"

// A provider whose client signs as alice on the `Indexed` devnet and reads the lane's bigname.
const provider = Effect.gen(function*() {
  const l1 = yield* Devnet.chain(Indexed, "l1")
  const bigname = yield* Bigname
  const client = Ensforge.make({
    chain: l1.chain,
    transports: { [l1.chainId]: http(l1.rpcUrl) },
    deployment: toDeployment(l1),
    indexer: IndexerBigname.make({ url: bigname.url }),
    account: accounts.alice,
    storage: Plan.memoryStorage(),
    publicRpc: false
  })

  return {
    l1,
    bigname,
    wrap: (children: React.ReactNode) => <EnsforgeProvider client={client}>{children}</EnsforgeProvider>
  }
})

// The indexer hooks against bigname indexing the chain. Nothing reverts in this lane, so each test reads or writes
// names no other test here touches.
DevnetTest.layer(Indexed)("indexer hooks on bigname", (it) => {
  it.layer(Bigname.layer, { timeout: "45 minutes" })((it) => {
    it.effect(
      "shows a subname a write hook created in indexer reads, without a manual refresh",
      () =>
        Effect.gen(function*() {
          const { wrap, bigname } = yield* provider
          // Alice holds every role at the root of the registry of `sub.v2-parent.eth`'s subnames.
          const parent = "sub.v2-parent.eth"
          const name = `hooked.${parent}`
          yield* bigname.waitForIndexed()
          const hook = yield* renderHook(
            () => ({
              write: useCreateSubname(),
              indexed: useRead(IndexerReads.getName, { name }),
              subnames: useSubnames({ name: parent, search: "hooked", match: "prefix" })
            }),
            undefined,
            wrap
          )
          const before = yield* hook.until(({ indexed, subnames }) =>
            indexed.status === "success" && !subnames.isLoading
          )

          yield* actUntil(Effect.sync(() => hook.current().write.send({ name, resolver: null })))
          const after = yield* hook.until(({ indexed, subnames }) =>
            indexed.data !== null && indexed.data !== undefined && subnames.items.length === 1
          )

          assert.isNull(before.indexed.data)
          assert.deepStrictEqual(before.subnames.items, [])
          assert.strictEqual(after.write.status, "success")
          assert.isTrue(isAddressEqual(after.indexed.data?.owner as Address, accounts.alice.address))
          assert.strictEqual(after.subnames.items[0]?.name, name)
        })
    )

    it.effect("pages through a name's subnames on bigname, as one read lists them", () =>
      Effect.gen(function*() {
        const { l1, wrap } = yield* provider
        const { facts } = yield* l1.fixtures.byId("v1.wrapped.sub")
        const parent = String(facts["parent"])
        const hook = yield* renderHook(
          () => ({
            all: useRead(IndexerReads.getSubnames, { name: parent, limit: 200 }),
            paged: useSubnames({ name: parent, limit: 2 })
          }),
          undefined,
          wrap
        )

        let current = yield* hook.until(({ all, paged }) => all.status === "success" && paged.pages.length === 1)
        while (current.paged.hasMore) {
          const loaded = current.paged.pages.length
          yield* actUntil(Effect.sync(() => hook.current().paged.loadMore()))
          current = yield* hook.until(({ paged }) => paged.pages.length > loaded && !paged.isLoadingMore)
        }

        assert.isAbove(current.paged.pages.length, 2)
        assert.deepStrictEqual(
          current.paged.items.map((item) => item.name),
          current.all.data?.items.map((item) => item.name)
        )
      }))
  })
})
