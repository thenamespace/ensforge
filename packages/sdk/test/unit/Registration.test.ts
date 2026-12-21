import { assert, describe, it } from "@effect/vitest"
import { Abis, Deployments } from "@ensforge/contracts"
import { Ensforge, Registration, Write } from "@ensforge/sdk/effect"
import { partsOf } from "@ensforge/sdk/internal/name/parts"
import { referrerOf } from "@ensforge/sdk/internal/registration/referrer"
import { revealSteps } from "@ensforge/sdk/internal/registration/registerPlan"
import type { RenewalQuote } from "@ensforge/sdk/internal/registration/renewal"
import { renewalsDue, renewSteps } from "@ensforge/sdk/internal/registration/renewPlan"
import { pendingCommitments, type PreparedName } from "@ensforge/sdk/internal/registration/steps"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as Struct from "effect/Struct"
import { type Address, bytesToHex, decodeFunctionData, hexToBigInt, size, zeroAddress, zeroHash } from "viem"
import { privateKeyToAccount } from "viem/accounts"
import { mainnet } from "viem/chains"

const signer = privateKeyToAccount("0x0123456789012345678901234567890123456789012345678901234567890123")
const other: Address = "0x00000000000000000000000000000000000000b0"
// No request reaches the transport: every case fails while the options are checked, before the first read.
const layer = Ensforge.layer({ chain: mainnet, account: signer })
const duration = Registration.years(1)

const registrar: Address = "0x0000000000000000000000000000000000000a01"
const renewer: Address = "0x0000000000000000000000000000000000000a02"
const token: Address = "0x0000000000000000000000000000000000000a03"
const approval = { to: token, data: "0x095ea7b3", value: 0n } as const
const times = { minCommitmentAge: 60n, maxCommitmentAge: 86_400n }

const prepared = (name: string, committedAt = 0n): PreparedName => ({
  ...partsOf(name),
  commitment: zeroHash,
  resolver: other,
  deploy: undefined,
  price: { base: 1n, premium: 0n },
  committedAt
})

const registration = (names: ReadonlyArray<PreparedName>, owned: boolean) => ({
  names,
  owned: owned ? { address: other, deploy: undefined, warnings: [] } : undefined,
  registrar,
  owner: signer.address,
  secret: zeroHash,
  subregistry: zeroAddress,
  duration,
  token,
  referrer: zeroHash,
  ...times,
  now: 10_000n
})

const quote = (name: string, overrides: Partial<RenewalQuote> = {}): RenewalQuote => ({
  name,
  label: name.slice(0, -4),
  route: "v2-registrar",
  spender: registrar,
  amount: 1n,
  expiry: 1_000_000n,
  duration,
  ...overrides
})

describe("Registration", () => {
  it.effect.each(
    [
      ["a name outside `.eth`", { names: "nick.com", duration }, "InvalidName"],
      ["a third-level name", { names: "pay.nick.eth", duration }, "InvalidName"],
      ["no names", { names: [], duration }, "InvalidName"],
      ["a negative duration", { names: "nick.eth", duration: -1n }, "InvalidDuration"],
      ["a duration past 100 years", { names: "nick.eth", duration: Registration.years(100) + 1n }, "InvalidDuration"],
      ["a duration past uint64", { names: "nick.eth", duration: 2n ** 64n }, "InvalidDuration"],
      ["the zero owner", { names: "nick.eth", duration, owner: zeroAddress }, "InvalidAddress"],
      ["a secret that is not 32 bytes", { names: "nick.eth", duration, secret: "0x1234" }, "InvalidArgument"],
      [
        "a referrer past 32 bytes",
        { names: "nick.eth", duration, referrer: `0x${"11".repeat(33)}` },
        "InvalidArgument"
      ],
      [
        "records without a resolver",
        { names: "nick.eth", duration, resolver: null, records: { texts: { url: "x" } } },
        "InvalidArgument"
      ],
      [
        "a primary name for two names",
        { names: ["nick.eth", "jeff.eth"], duration, primaryName: true },
        "InvalidArgument"
      ],
      [
        "a primary name for someone else",
        { names: "nick.eth", duration, owner: other, primaryName: true },
        "InvalidArgument"
      ],
      [
        "the shared resolver for someone else",
        { names: "nick.eth", duration, owner: other, resolver: "owned" },
        "InvalidArgument"
      ]
    ] as const
  )("refuses to register %s before reading the chain", ([, options, reason]) =>
    Effect.gen(function*() {
      const error = yield* Effect.flip(Write.prepare(Registration.register(options as Registration.RegisterOptions)))
        .pipe(Effect.provide(layer))

      assert.strictEqual(error.reason._tag, reason)
    }))

  it.effect("refuses a TLD or the root as a name to check, price, register or renew", () =>
    Effect.gen(function*() {
      const reasons = yield* Effect.forEach(["eth", "com", ""], (name) =>
        Effect.forEach([
          Effect.asVoid(Registration.isAvailable({ name })),
          Effect.asVoid(Registration.getPrice({ name, duration })),
          Effect.asVoid(Write.prepare(Registration.register({ names: name, duration }))),
          Effect.asVoid(Write.prepare(Registration.renew({ names: name, duration })))
        ], (action) => Effect.flip(action).pipe(Effect.map((error) => error.reason._tag)))).pipe(
          Effect.provide(layer)
        )

      assert.deepStrictEqual(reasons, Array(3).fill(Array(4).fill("InvalidName")))
    }), { meta: { cases: ["H14"] } })

  it.effect("refuses registration and renewal on a deployment without ENSv2", () =>
    Effect.gen(function*() {
      const v1Only = Ensforge.layer({
        chain: mainnet,
        account: signer,
        deployment: Struct.omit(Deployments.mainnet, ["v2"])
      })

      const errors = yield* Effect.all([
        Effect.flip(Registration.getPrice({ name: "nick.eth", duration })),
        Effect.flip(Write.prepare(Registration.register({ names: "nick.eth", duration }))),
        Effect.flip(Write.prepare(Registration.renew({ names: "nick.eth", duration })))
      ]).pipe(Effect.provide(v1Only))

      assert.deepStrictEqual(errors.map((error) => error.reason._tag), [
        "UnsupportedOnDeployment",
        "UnsupportedOnDeployment",
        "UnsupportedOnDeployment"
      ])
    }), { meta: { cases: ["M:F8"] } })

  it.prop(
    "pads a referrer of 1 to 32 bytes to 32 bytes, keeping its value",
    { bytes: Schema.Uint8Array.check(Schema.isBetweenLength(1, 32)) },
    ({ bytes }) => {
      const referrer = referrerOf(bytesToHex(bytes), { operation: "test" })

      return Result.isSuccess(referrer) && size(referrer.success) === 32
        && hexToBigInt(referrer.success) === hexToBigInt(bytesToHex(bytes))
    },
    { meta: { cases: ["G25"] } }
  )

  it("waits for a commitment until its minimum age, and commits again from its maximum age", {
    meta: { cases: ["G06"] }
  }, () => {
    const committedAt = 1_000n
    const cases = [
      [committedAt + 59n, [], committedAt],
      [committedAt + 60n, [], undefined],
      [committedAt + 86_399n, [], undefined],
      [committedAt + 86_400n, ["one.eth"], undefined]
    ] as const

    for (const [now, toCommit, waitsFrom] of cases) {
      const pending = pendingCommitments([prepared("one.eth", committedAt)], { now, ...times })

      assert.deepStrictEqual<ReadonlyArray<string>>(pending.toCommit.map((name) => name.name), toCommit, String(now))
      assert.strictEqual(pending.committedAt, waitsFrom, String(now))
      assert.strictEqual(pending.warnings.length, toCommit.length, String(now))
    }
  })

  it("pays with the commits from a wallet, and in the reveal's one execution through a route", () => {
    const primary = { calls: [{ to: other, data: "0x01", value: 0n }], signerCalls: [], warnings: [] } as const
    const input = {
      registration: registration([prepared("one.eth")], true),
      approvals: [approval],
      records: [],
      primary
    }

    const wallet = revealSteps({ ...input, routed: false })
    const routed = revealSteps({ ...input, routed: true })

    assert.deepStrictEqual(wallet.map((step) => [step.id, step.calls.length, step.waitFor?.seconds]), [
      ["commit", 2, undefined],
      ["register", 1, 61n],
      ["primaryName", 1, undefined]
    ])
    assert.deepStrictEqual(routed.map((step) => [step.id, step.calls.length]), [["commit", 1], ["register", 4]])
    assert.deepStrictEqual(routed[1]?.calls[0], approval)
    assert.deepStrictEqual(
      decodeFunctionData({ abi: Abis.shared.erc20, data: routed[1]?.calls.at(-1)?.data ?? "0x" }).args,
      [registrar, 0n]
    )
  })

  it("leaves a name's renewal out once it reaches `until`, and refuses when every name does", () => {
    const context = { operation: "test" }
    const reached = quote("done.eth", { duration: 0n })

    const partial = renewalsDue([reached, quote("due.eth")], { now: 0n, until: 1n, context })
    const none = renewalsDue([reached], { now: 0n, until: 1n, context })

    assert.deepStrictEqual(
      Result.map(partial, ({ renewing, warnings }) => [renewing.map((due) => due.name), warnings.map((w) => w.code)]),
      Result.succeed([["due.eth"], ["NAME_ALREADY_RENEWED"]])
    )
    assert.strictEqual(Result.isFailure(none) && none.failure.reason._tag, "NameAlreadyRenewed")
  })

  it("refuses a renewal that leaves a name expired or expiring within a day", () => {
    const context = { operation: "test" }
    const now = 2_000_000n
    // The renewal counts from the old expiry: a day past `now` is the least it may reach.
    const minimum = now + 86_400n + 1n - 1_000_000n

    const enough = renewalsDue([quote("late.eth", { duration: minimum })], { now, until: undefined, context })
    const short = renewalsDue([quote("late.eth", { duration: minimum - 1n })], { now, until: undefined, context })

    assert.isTrue(Result.isSuccess(enough))
    assert.strictEqual(Result.isFailure(short) && short.failure.reason._tag, "DurationTooShort")
  })

  it("renews in calls of at most 25 names per route, each its own step", () => {
    const names = Array.from({ length: 26 }, (_, index) => quote(`name-${index}.eth`))

    const steps = renewSteps([...names, quote("old.eth", { route: "v1-renewer", spender: renewer })], {
      approvals: [approval],
      token,
      referrer: zeroHash
    })
    const single = renewSteps([quote("one.eth")], { approvals: [], token, referrer: zeroHash })
    const first = decodeFunctionData({ abi: Abis.v2.ethRegistrar, data: steps[1]?.calls[0]?.data ?? "0x" })

    assert.deepStrictEqual(steps.map((step) => step.id), ["approve", "renew:v2:0", "renew:v2:1", "renew:v1:0"])
    assert.strictEqual(first.functionName, "renewBatch")
    assert.strictEqual(first.functionName === "renewBatch" ? first.args[0].length : 0, 25)
    assert.deepStrictEqual(single.map((step) => step.id), ["renew"])
  })
})
