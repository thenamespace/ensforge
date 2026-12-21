import { useAtomValue } from "@effect/atom-react/Hooks"
import { assert } from "@effect/vitest"
import { EnsforgeProvider, Read, useEnsforge } from "@ensforge/react"
import { runtimeFor } from "@ensforge/react/internal/runtime"
import { Records } from "@ensforge/sdk/effect"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as AsyncResult from "effect/reactivity/AsyncResult"
import * as React from "react"

import { actUntil, render } from "../render.test-utils.ts"
import { mainnetClient } from "./client.test-utils.ts"

const text = Read.make({ key: "Records.getText", run: Records.getText })

// Reads a `Read` the way the read hooks do: an atom of the provider client's runtime that runs the read's Effect.
const Url = (props: { readonly name: string; readonly done: Deferred.Deferred<string | null, unknown> }) => {
  const client = useEnsforge()
  const atom = React.useMemo(() => runtimeFor(client).atom(text.run({ name: props.name, key: "url" })), [
    client,
    props.name
  ])
  const result = useAtomValue(atom)

  React.useEffect(() => {
    if (AsyncResult.isSuccess(result)) Deferred.doneUnsafe(props.done, Exit.succeed(result.value))
    if (AsyncResult.isFailure(result)) Deferred.doneUnsafe(props.done, Exit.fail(result.cause))
  }, [result, props.done])

  return AsyncResult.isSuccess(result) ? result.value : "loading"
}

DevnetTest.layer(Mainnet)("EnsforgeProvider on the Mainnet devnet", (it) => {
  it.effect("runs a Read with the provider's client and renders its value", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const { name } = yield* l1.fixtures.byId("records.v2")
      const done = yield* Deferred.make<string | null, unknown>()

      const { container } = yield* render(
        <EnsforgeProvider client={client}>
          <Url name={name} done={done} />
        </EnsforgeProvider>
      )
      const url = yield* actUntil(Deferred.await(done))

      assert.strictEqual(url, "https://ensforge.com")
      assert.strictEqual(container.textContent, "https://ensforge.com")
    }))
})
