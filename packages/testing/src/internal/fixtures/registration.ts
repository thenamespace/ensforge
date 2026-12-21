import { mockErc20Abi } from "devnet/modules/tokens"
import * as Effect from "effect/Effect"
import { type Address, maxUint256, zeroAddress, zeroHash } from "viem"

import * as Accounts from "../../Accounts.ts"
import { moduleDeployer } from "../deployer.ts"
import { labelId } from "./builders/names.ts"
import { registerV1 } from "./builders/v1.ts"
import { registerV2 } from "./builders/v2.ts"
import type * as Context from "./Context.ts"
import { days, durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

// Mints the devnet's USDC to alice and lets `spender` take it, for renewals.
const fundUsdc = Effect.fnUntraced(function*(c: Context.Context, spender: Address) {
  const v2 = yield* c.v2
  const usdc = { address: v2.paymentTokens.usdc, abi: mockErc20Abi }

  yield* c.call(usdc, "mint", [Accounts.alice.address, BigInt("10") ** BigInt("15")])
  yield* c.call(usdc, "approve", [spender, maxUint256], { account: Accounts.alice })

  return usdc.address
})

/**
 * Price tiers by code point, an ENSv2 premium, and renewals in grace through both renewers.
 */
export const registration: ReadonlyArray<Fixture> = [
  ...([
    ["registration.price.3cp", "fx3", ["M:C9", "G03"]],
    ["registration.price.4cp", "four", ["M:C9"]],
    ["registration.price.5cp", "fiver", ["M:C9"]],
    // Three code points, one grapheme: priced as a three-character name.
    ["registration.price.emoji-zwj", "🍄‍🟫", ["M:C9", "G01"]]
  ] as const).map(([id, label, cases]): Fixture => ({
    id,
    cases,
    tags: { kind: "v2-native", state: "registered", price: `${[...label].length}cp` },
    v2: true,
    postlaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV2(c, { label, owner: Accounts.alice, duration: durations.active })

      return { ...name, codePoints: [...label].length }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      const owner = yield* c.read(v2.ethRegistry, "findOwner", [label])
      yield* c.expect("owner", owner, Accounts.alice.address)
      yield* c.expect("name", facts["name"], `${label}.eth`)
    })
  })),
  {
    id: "registration.v2-premium",
    cases: ["G14"],
    tags: { kind: "v2-native", state: "premium" },
    v2: true,
    postlaunch: (c) => registerV2(c, { label: "v2-premium", owner: Accounts.alice, duration: durations.v2Premium }),
    check: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const [, premium] = yield* c.read(v2.ethRegistrar, "getRegisterPrice", [
        "v2-premium",
        days(BigInt("365")),
        v2.paymentTokens.usdc
      ])

      yield* c.expect("premium > 0", premium > BigInt("0"), true)
    })
  },
  {
    id: "registration.v2-renewed-in-grace",
    cases: ["T09", "G11"],
    tags: { kind: "v2-native", state: "renewed-in-grace" },
    v2: true,
    // Renewed during grace: the new expiry counts from the old one, not from now.
    postlaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV2(c, {
        label: "v2-late-renewal",
        owner: Accounts.alice,
        duration: durations.v2Grace
      })

      return { name: name.name, firstExpiry: name.expiry }
    }),
    afterTime: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const usdc = yield* fundUsdc(c, v2.ethRegistrar.address)
      yield* c.call(
        v2.ethRegistrar,
        "renew",
        [{ label: "v2-late-renewal", duration: days(BigInt("365")), referrer: zeroHash }, usdc],
        { account: Accounts.alice }
      )

      return { renewedBy: days(BigInt("365")) }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      const expiry = yield* c.read(v2.ethRegistry, "findExpiry", ["v2-late-renewal"])

      yield* c.expect("expiry", expiry, BigInt(String(facts["firstExpiry"])) + days(BigInt("365")))
    })
  },
  {
    id: "registration.v1-renewed-by-renewer",
    cases: ["G12", "G13", "M:A5"],
    tags: { kind: "v1-unwrapped", state: "renewed-after-launch" },
    v2: true,
    launched: true,
    // An unmigrated ENSv1 name in grace after the launch, renewed through ETHRenewerV1, which renews only names ENSv2
    // reserved for them (premigration). Before the launch the ENSv2 deployer owns the BatchRegistrar.
    prelaunch: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const name = yield* registerV1(c, { label: "v1-renewed", owner: Accounts.alice, duration: durations.v1Grace })
      yield* c.call(
        v2.batchRegistrar,
        "batchRegister",
        [zeroAddress, v2.ensV1Resolver.address, ["v1-renewed"], [name.expiry + BigInt("1") + days(BigInt("62"))]],
        { account: moduleDeployer("ensV2") }
      )

      return { name: name.name, firstExpiry: name.expiry }
    }),
    afterTime: Effect.fnUntraced(function*(c) {
      const v2 = yield* c.v2

      const usdc = yield* fundUsdc(c, v2.ethRenewerV1.address)
      yield* c.call(
        v2.ethRenewerV1,
        "renew",
        [{ label: "v1-renewed", duration: days(BigInt("365")), referrer: zeroHash }, usdc],
        { account: Accounts.alice }
      )

      return { renewedBy: days(BigInt("365")) }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const expiry = yield* c.read(c.v1.baseRegistrar, "nameExpires", [labelId("v1-renewed")])

      yield* c.expect("expiry", expiry, BigInt(String(facts["firstExpiry"])) + days(BigInt("365")))
    })
  }
]
