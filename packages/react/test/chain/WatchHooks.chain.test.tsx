import { assert } from "@effect/vitest"
import { Abis } from "@ensforge/contracts"
import { EnsforgeProvider, useText, useWatchName } from "@ensforge/react"
import { Mainnet } from "@ensforge/sdk/test/devnet"
import { accounts } from "@ensforge/sdk/test/devnet/accounts"
import { factAddress } from "@ensforge/sdk/test/devnet/fixtures/Fixture"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as React from "react"
import { encodeFunctionData, namehash } from "viem"

import { actUntil, render } from "../render.test-utils.ts"
import { mainnetClient } from "./client.test-utils.ts"

const url = "https://live.example"

// Watches a name next to a plain text read of it, and completes `started` once both answered, and `updated` once
// both show `url`.
function Live(props: {
  readonly name: string
  readonly started: Deferred.Deferred<void>
  readonly updated: Deferred.Deferred<{ readonly changed: ReadonlyArray<string> }>
}) {
  const watched = useWatchName({ name: props.name, records: { texts: ["url"] }, pollingInterval: "50 millis" })
  const text = useText({ name: props.name, key: "url" })

  React.useEffect(() => {
    if (watched.data === undefined || text.status !== "success") return

    Deferred.doneUnsafe(props.started, Effect.void)
    if (watched.data.records?.texts.url === url && text.data === url && !text.isRefreshing) {
      Deferred.doneUnsafe(props.updated, Effect.succeed({ changed: watched.data.changed }))
    }
  }, [watched.data, text.status, text.data, text.isRefreshing, props.started, props.updated, props.name])

  return null
}

DevnetTest.layer(Mainnet, { isolate: true })("watch hooks on the Mainnet devnet", (it) => {
  it.effect("useWatchName shows a record change, and refreshes the name's cached reads", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const fixture = yield* l1.fixtures.byId("records.v1")
      const started = yield* Deferred.make<void>()
      const updated = yield* Deferred.make<{ readonly changed: ReadonlyArray<string> }>()

      yield* render(
        <EnsforgeProvider client={client}>
          <Live name={fixture.name} started={started} updated={updated} />
        </EnsforgeProvider>
      )
      yield* actUntil(Deferred.await(started))
      const change = yield* actUntil(Effect.gen(function*() {
        yield* l1.send({
          account: accounts.alice,
          to: factAddress(fixture.facts, "resolver"),
          data: encodeFunctionData({
            abi: Abis.v1.publicResolver,
            functionName: "setText",
            args: [namehash(fixture.name), "url", url]
          })
        })

        return yield* Deferred.await(updated)
      }))

      assert.deepStrictEqual(change.changed, ["records"])
    }))
})
