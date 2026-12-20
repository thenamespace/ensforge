import type { Ensforge, Write } from "@ensforge/sdk"
import { Migration, Write as PromiseWrite } from "@ensforge/sdk"
import {
  type Ensforge as EffectEnsforge,
  Migration as EffectMigration,
  Write as EffectWrite
} from "@ensforge/sdk/effect"
import type * as Effect from "effect/Effect"
import { describe, expect, it } from "tstyche"

declare const ens: Ensforge.Ensforge

describe("Migration.migrate", () => {
  it("takes names as strings or objects, alone or in a list", () => {
    expect(Migration.migrate).type.toBeCallableWith({ names: "nick.eth" })
    expect(Migration.migrate).type.toBeCallableWith({
      names: ["nick.eth", { name: "parent.eth", subnames: ["pay"], records: { texts: { url: "https://x" } } }]
    })
    expect(Migration.migrate).type.not.toBeCallableWith({ names: [{ subnames: [] }] })
  })

  it("renews for a duration", () => {
    expect(Migration.migrate).type.toBeCallableWith({ names: "nick.eth", renew: { duration: 31_536_000n } })
    expect(Migration.migrate).type.not.toBeCallableWith({ names: "nick.eth", renew: { paymentToken: "usdc" } })
  })

  it("sends to the migrated names and what stays behind, failing with the migration's errors", () => {
    expect(PromiseWrite.send(ens, Migration.migrate({ names: "nick.eth" }))).type.toBe<
      Promise<Write.Write.Result<Migration.Output>>
    >()
    expect(EffectWrite.send(EffectMigration.migrate({ names: "nick.eth" }))).type.toBe<
      Effect.Effect<
        Write.Write.Result<Migration.Output>,
        Migration.migrate.ErrorType | Write.Write.SendError,
        EffectEnsforge.Ensforge
      >
    >()
  })
})

describe("Migration.get", () => {
  it("answers a status with what the indexer discovered", () => {
    expect(Migration.get(ens, { name: "nick.eth", resolver: "keep" })).type.toBe<
      Promise<Migration.Status & { readonly discovered: Migration.Discovery | null }>
    >()
    expect(Migration.get).type.not.toBeCallableWith(ens, { name: "nick.eth", resolver: "public" })
  })
})
