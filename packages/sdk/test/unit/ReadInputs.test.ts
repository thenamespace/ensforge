import { assert, describe, it } from "@effect/vitest"
import { Ensforge, Name, PrimaryName, Records, Resolver } from "@ensforge/sdk"
import * as Effects from "@ensforge/sdk/effect"
import * as Effect from "effect/Effect"
import { http, zeroAddress } from "viem"
import { mainnet } from "viem/chains"

// A transport that counts requests; nothing listens on the port, so a sent request would fail.
let requests = 0
const options = {
  chain: mainnet,
  transports: { [mainnet.id]: http("http://127.0.0.1:9", { onFetchRequest: () => void requests++ }) },
  publicRpc: false
} as const
const ens = Ensforge.make(options)
const layer = Effects.Ensforge.layer(options)

const invalid = "a..eth"
const promiseReads: ReadonlyArray<readonly [string, () => Promise<unknown>]> = [
  ["Name.get", () => Name.get(ens, { name: invalid })],
  ["Name.getLocation", () => Name.getLocation(ens, { name: invalid })],
  ["Name.getLabel", () => Name.getLabel(ens, { labelhash: "0x1234" })],
  ["PrimaryName.get", () => PrimaryName.get(ens, { address: "0x1234" })],
  ["PrimaryName.get coin", () => PrimaryName.get(ens, { address: zeroAddress, coin: "btc" })],
  ["Records.get", () => Records.get(ens, { name: invalid, texts: ["url"] })],
  ["Records.getAddress", () => Records.getAddress(ens, { name: invalid })],
  ["Records.getAddress coin", () => Records.getAddress(ens, { name: "nick.eth", coin: "not-a-coin" })],
  ["Records.getText", () => Records.getText(ens, { name: invalid, key: "url" })],
  ["Records.getContentHash", () => Records.getContentHash(ens, { name: invalid })],
  ["Records.getAvatar", () => Records.getAvatar(ens, { name: invalid })],
  ["Records.getHeader", () => Records.getHeader(ens, { name: invalid })],
  ["Resolver.get", () => Resolver.get(ens, { name: invalid })],
  ["Resolver.getLink", () => Resolver.getLink(ens, { name: invalid })],
  ["Resolver.resolve", () => Resolver.resolve(ens, { name: "nick.eth", data: "0x12" })]
]
const effectReads: ReadonlyArray<
  Effect.Effect<unknown, Effects.EnsforgeError.EnsforgeError, Effects.Ensforge.Ensforge>
> = [
  Effects.Name.get({ name: invalid }),
  Effects.Name.getLocation({ name: invalid }),
  Effects.Name.getLabel({ labelhash: "0x1234" }),
  Effects.PrimaryName.get({ address: "0x1234" }),
  Effects.PrimaryName.get({ address: zeroAddress, coin: "btc" }),
  Effects.Records.get({ name: invalid, texts: ["url"] }),
  Effects.Records.getAddress({ name: invalid }),
  Effects.Records.getAddress({ name: "nick.eth", coin: "not-a-coin" }),
  Effects.Records.getText({ name: invalid, key: "url" }),
  Effects.Records.getContentHash({ name: invalid }),
  Effects.Records.getAvatar({ name: invalid }),
  Effects.Records.getHeader({ name: invalid }),
  Effects.Resolver.get({ name: invalid }),
  Effects.Resolver.getLink({ name: invalid }),
  Effects.Resolver.resolve({ name: "nick.eth", data: "0x12" })
]

describe("read inputs", () => {
  it("rejects an invalid name, address, coin, labelhash or calldata from every Promise read before sending a request", async () => {
    requests = 0

    const errors = await Promise.all(promiseReads.map(([, read]) => read().then(() => undefined, (error) => error)))

    for (const [index, error] of errors.entries()) {
      assert.strictEqual(error?._tag, "InputError", promiseReads[index]?.[0])
    }
    assert.strictEqual(requests, 0)
  })

  it.effect("fails every Effect read with the error its Promise twin rejects with", () =>
    Effect.gen(function*() {
      const promised = yield* Effect.forEach(promiseReads, ([, read]) =>
        Effect.flip(Effect.tryPromise({ try: read, catch: (error) => error })))

      const errors = yield* Effect.forEach(effectReads, Effect.flip).pipe(Effect.provide(layer))

      assert.deepStrictEqual(
        errors.map((error) => [error._tag, error.reason._tag, error.operation]),
        promised.map((
          error
        ) => [
          Reflect.get(Object(error), "_tag"),
          Reflect.get(Object(error), "reason")?._tag,
          Reflect.get(Object(error), "operation")
        ])
      )
    }))
})
