import { assert } from "@effect/vitest"
import {
  EnsforgeProvider,
  type ReadResult,
  useAddress,
  useAvailability,
  useAvatar,
  useMigrationStatus,
  useName,
  usePermissionExplanation,
  usePermissions,
  usePrimaryName,
  useRecords,
  useRegistrationPrice,
  useText,
  useTypedRecords
} from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import {
  Ensforge as EnsforgeService,
  Migration,
  Name,
  Permission,
  PrimaryName,
  Records,
  Registration
} from "@ensforge/sdk/effect"
import { Mainnet } from "@ensforge/sdk/test/devnet"
import { accounts } from "@ensforge/sdk/test/devnet/accounts"
import { DevnetTest } from "devnet/vitest/effect"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Schema from "effect/Schema"
import * as React from "react"

import { actUntil, render } from "../render.test-utils.ts"
import { mainnetClient } from "./client.test-utils.ts"

const year = 31_536_000n

// Calls a read hook and completes `done` with its first answer.
function Probe<A>(props: {
  readonly use: () => ReadResult<A, unknown>
  readonly done: Deferred.Deferred<A, unknown>
}) {
  const { status, data, error } = props.use()

  React.useEffect(() => {
    if (status === "success") Deferred.doneUnsafe(props.done, Exit.succeed(data as A))
    if (status === "error") Deferred.doneUnsafe(props.done, Exit.fail(error))
  }, [status, data, error, props.done])

  return null
}

// What a hook answers below a provider of `client`, and what the sdk's own read answers with the same client.
const answers = Effect.fnUntraced(function*<A, E>(
  client: Ensforge.Ensforge,
  use: () => ReadResult<A, E>,
  sdk: Effect.Effect<A, E, EnsforgeService.Ensforge>
) {
  const done = yield* Deferred.make<A, unknown>()

  yield* render(
    <EnsforgeProvider client={client}>
      <Probe use={use} done={done} />
    </EnsforgeProvider>
  )
  const hook = yield* actUntil(Deferred.await(done))
  const expected = yield* Effect.provideService(sdk, EnsforgeService.Ensforge, client)

  return { hook, expected }
})

DevnetTest.layer(Mainnet)("named read hooks on the Mainnet devnet", (it) => {
  it.effect("useName reads a name's state", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const { name } = yield* l1.fixtures.byId("records.v2")

      const { hook, expected } = yield* answers(client, () => useName({ name }), Name.get({ name }))

      assert.deepStrictEqual(hook, expected)
      assert.strictEqual(hook.owner, accounts.bob.address)
    }))

  it.effect("useText, useAddress and useAvatar read one record", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const { name } = yield* l1.fixtures.byId("records.v2")

      const text = yield* answers(client, () => useText({ name, key: "url" }), Records.getText({ name, key: "url" }))
      const address = yield* answers(client, () => useAddress({ name }), Records.getAddress({ name }))
      const avatar = yield* answers(client, () => useAvatar({ name }), Records.getAvatar({ name }))

      assert.deepStrictEqual([text.hook, address.hook, avatar.hook], [text.expected, address.expected, avatar.expected])
      assert.deepStrictEqual([text.hook, address.hook], ["https://ensforge.com", accounts.bob.address])
    }))

  it.effect("useRecords reads the selected records", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const { name } = yield* l1.fixtures.byId("records.v2")
      const selection = { name, texts: ["url"], addresses: ["eth"], contentHash: true } as const

      const { hook, expected } = yield* answers(client, () => useRecords(selection), Records.get(selection))

      assert.deepStrictEqual(hook, expected)
      assert.deepStrictEqual([hook.texts.url, hook.addresses.eth], ["https://ensforge.com", accounts.bob.address])
    }))

  it.effect("useTypedRecords reads a schema's records, decoded", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const { name } = yield* l1.fixtures.byId("records.v2")
      const Profile = Records.schema({
        texts: { url: Schema.URLFromString, "com.example.unset": Schema.String },
        addresses: { eth: true }
      })

      const { hook, expected } = yield* answers(
        client,
        () => useTypedRecords({ name, schema: Profile }),
        Records.getTyped({ name, schema: Profile })
      )

      assert.deepStrictEqual(hook, expected)
      assert.deepStrictEqual(
        [hook.texts.url?.href, hook.texts["com.example.unset"], hook.addresses.eth],
        ["https://ensforge.com/", null, accounts.bob.address]
      )
    }), { meta: { cases: ["K46"] } })

  it.effect("usePrimaryName reads an address's primary name", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const { facts } = yield* l1.fixtures.byId("primary.addr-reverse")
      const address = accounts.alice.address

      const { hook, expected } = yield* answers(client, () => usePrimaryName({ address }), PrimaryName.get({ address }))

      assert.strictEqual(hook, expected)
      assert.strictEqual(hook, facts["name"])
    }))

  it.effect("useAvailability and useRegistrationPrice read a registration", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const { name: taken } = yield* l1.fixtures.byId("records.v2")
      const free = "react-hooks-free.eth"

      const available = yield* answers(
        client,
        () => useAvailability({ name: free }),
        Registration.isAvailable({ name: free })
      )
      const unavailable = yield* answers(
        client,
        () => useAvailability({ name: taken }),
        Registration.isAvailable({ name: taken })
      )
      const price = yield* answers(
        client,
        () => useRegistrationPrice({ name: free, duration: year }),
        Registration.getPrice({ name: free, duration: year })
      )

      assert.deepStrictEqual([available.hook, unavailable.hook], [true, false])
      assert.deepStrictEqual(price.hook, price.expected)
    }))

  it.effect("usePermissions, usePermissionExplanation and useMigrationStatus read what an account may do", () =>
    Effect.gen(function*() {
      const { client, l1 } = yield* mainnetClient()
      const { name } = yield* l1.fixtures.byId("records.v2")
      const migrated = yield* l1.fixtures.byId("migration.unwrapped")
      const account = accounts.bob.address

      const permissions = yield* answers(
        client,
        () => usePermissions({ name, account }),
        Permission.get({ name, account })
      )
      const explanation = yield* answers(
        client,
        () => usePermissionExplanation({ name, account }),
        Permission.explain({ name, account })
      )
      const migration = yield* answers(
        client,
        () => useMigrationStatus({ name: migrated.name }),
        Migration.get({ name: migrated.name })
      )

      assert.deepStrictEqual(permissions.hook, permissions.expected)
      assert.deepStrictEqual(explanation.hook, explanation.expected)
      assert.deepStrictEqual(migration.hook, migration.expected)
    }))
})
