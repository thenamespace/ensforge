import * as Fuses from "@ensforge/contracts/Fuses"
import * as Effect from "effect/Effect"
import { hexToBigInt, namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { labelId } from "./builders/names.ts"
import { registerV1, wrapperData } from "./builders/v1.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

const fuse = Fuses.nameWrapper

// The NameWrapper adds these to every wrapped `.eth` second-level name.
const eth2ldFuses = fuse.parentCannotControl | fuse.isDotEth

const locked = fuse.cannotUnwrap

const wrappedEth = (
  id: string,
  label: string,
  ownerFuses: number,
  cases: ReadonlyArray<string>,
  tags: { readonly [axis: string]: string }
): Fixture => ({
  id,
  cases,
  tags: { kind: "v1-wrapped", state: "registered", ...tags },
  prelaunch: Effect.fnUntraced(function*(c) {
    const name = yield* registerV1(c, {
      label,
      owner: Accounts.alice,
      duration: durations.active,
      controller: "wrapped",
      fuses: ownerFuses
    })
    // The wrapper's own expiry: the registrar's plus the 90-day grace period.
    const data = yield* wrapperData(c, name.name)

    return { ...name, wrapperExpiry: data.expiry }
  }),
  check: Effect.fnUntraced(function*(c, facts) {
    const data = yield* wrapperData(c, String(facts["name"]))

    yield* c.expect("owner", data.owner, Accounts.alice.address)
    yield* c.expect("fuses", data.fuses, ownerFuses | eth2ldFuses)
  })
})

/**
 * The NameWrapper's `.eth` second-level names: fuses, approvals, expiry and desync. The locked `w-parent.eth` here is
 * the parent of `wrapperSubnames`.
 */
export const wrapper: ReadonlyArray<Fixture> = [
  wrappedEth("v1.wrapped", "w-plain", 0, ["M:A7", "W16", "T03"], { fuses: "none" }),
  wrappedEth("v1.wrapped.locked", "w-parent", locked, ["M:A8"], { fuses: "CU" }),
  ...([
    ["cannot-transfer", fuse.cannotTransfer, "CT", ["M:A8", "M08", "W30"]],
    ["cannot-set-resolver", fuse.cannotSetResolver, "CSR", ["M:A8", "M07"]],
    ["cannot-set-ttl", fuse.cannotSetTtl, "CST", ["M:A8"]],
    ["cannot-create-subdomain", fuse.cannotCreateSubdomain, "CCS", ["M:A8", "W38"]],
    ["cannot-burn-fuses", fuse.cannotBurnFuses, "CBF", ["M:A8", "W38"]],
    [
      "all",
      fuse.cannotBurnFuses | fuse.cannotTransfer | fuse.cannotSetResolver | fuse.cannotSetTtl
      | fuse.cannotCreateSubdomain | fuse.cannotApprove,
      "all",
      ["M:A8"]
    ]
  ] as const).map(([suffix, extra, tag, cases]) =>
    wrappedEth(`v1.wrapped.locked.${suffix}`, `w-${suffix}`, locked | extra, cases, { fuses: `CU+${tag}` })
  ),
  {
    id: "v1.wrapped.approved",
    cases: ["W12", "W13", "M:D5"],
    tags: { kind: "v1-wrapped", state: "registered", approval: "token-approved" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, {
        label: "w-approved",
        owner: Accounts.alice,
        duration: durations.active,
        controller: "wrapped"
      })

      yield* c.call(c.v1.nameWrapper, "approve", [Accounts.approved.address, hexToBigInt(name.node)], {
        account: Accounts.alice
      })

      return { ...name, approved: Accounts.approved.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const approved = yield* c.read(c.v1.nameWrapper, "getApproved", [
        hexToBigInt(namehash(String(facts["name"])))
      ])

      yield* c.expect("approved", approved, Accounts.approved.address)
    })
  },
  {
    id: "v1.wrapped.locked.cannot-approve",
    cases: ["W11", "M:A8"],
    tags: { kind: "v1-wrapped", state: "registered", fuses: "CU+CA", approval: "frozen" },
    // The approval is set first, then frozen by burning CANNOT_APPROVE.
    prelaunch: Effect.fnUntraced(function*(c) {
      const account = { account: Accounts.alice }

      const name = yield* registerV1(c, {
        label: "w-frozen-approval",
        owner: Accounts.alice,
        duration: durations.active,
        controller: "wrapped",
        fuses: locked
      })
      yield* c.call(c.v1.nameWrapper, "approve", [Accounts.approved.address, hexToBigInt(name.node)], account)
      yield* c.call(c.v1.nameWrapper, "setFuses", [name.node, fuse.cannotApprove], account)

      return { ...name, approved: Accounts.approved.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const approved = yield* c.read(c.v1.nameWrapper, "getApproved", [
        hexToBigInt(namehash(String(facts["name"])))
      ])
      const data = yield* wrapperData(c, String(facts["name"]))

      yield* c.expect("approved", approved, Accounts.approved.address)
      yield* c.expect("fuses", data.fuses, locked | fuse.cannotApprove | eth2ldFuses)
    })
  },
  {
    id: "v1.wrapped.grace",
    cases: ["M:A13", "W07"],
    tags: { kind: "v1-wrapped", state: "grace" },
    prelaunch: Effect.fnUntraced(function*(c) {
      return yield* registerV1(c, {
        label: "w-grace",
        owner: Accounts.alice,
        duration: durations.v1Grace,
        controller: "wrapped"
      })
    }),
    // In the registrar's grace period the wrapper token still exists (wrapper expiry = + 90 days).
    check: Effect.fnUntraced(function*(c, facts) {
      const data = yield* wrapperData(c, String(facts["name"]))
      const registrarExpiry = yield* c.read(c.v1.baseRegistrar, "nameExpires", [labelId("w-grace")])
      const now = yield* c.clock.now

      yield* c.expect("wrapper owner", data.owner, Accounts.alice.address)
      yield* c.expect("registrar expired", registrarExpiry < now, true)
    })
  },
  {
    id: "v1.wrapped.expired",
    cases: ["W08", "W21"],
    tags: { kind: "v1-wrapped", state: "expired" },
    prelaunch: Effect.fnUntraced(function*(c) {
      return yield* registerV1(c, {
        label: "w-expired",
        owner: Accounts.alice,
        duration: durations.expired,
        controller: "wrapped",
        fuses: locked | fuse.cannotTransfer
      })
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const data = yield* wrapperData(c, String(facts["name"]))

      yield* c.expect("owner", data.owner, zeroAddress)
      yield* c.expect("fuses", data.fuses, 0)
    })
  },
  {
    id: "v1.wrapped.desynced",
    cases: ["O07", "O08"],
    tags: { kind: "v1-wrapped", state: "desynced" },
    // Renewed through the 2020 controller, which extends the registrar but not the wrapper.
    prelaunch: Effect.fnUntraced(function*(c) {
      const controller = c.v1.legacyEthRegistrarController

      const name = yield* registerV1(c, {
        label: "w-desynced",
        owner: Accounts.alice,
        duration: durations.expired,
        controller: "wrapped"
      })
      const price = (yield* c.read(controller, "rentPrice", ["w-desynced", durations.active])) as bigint
      yield* c.call(controller, "renew", ["w-desynced", durations.active], {
        account: Accounts.alice,
        value: price * BigInt("2")
      })
      const registrarExpiry = yield* c.read(c.v1.baseRegistrar, "nameExpires", [labelId("w-desynced")])
      const data = yield* wrapperData(c, name.name)

      return { name: name.name, registrarExpiry, wrapperExpiry: data.expiry }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const registrarExpiry = BigInt(String(facts["registrarExpiry"]))
      const wrapperExpiry = BigInt(String(facts["wrapperExpiry"]))
      const now = yield* c.clock.now

      yield* c.expect("desynced", wrapperExpiry < registrarExpiry, true)
      // The wrapper reads expired while the registrar registration is live.
      yield* c.expect("wrapper expired", wrapperExpiry < now, true)
      yield* c.expect("registrar live", registrarExpiry > now, true)
    })
  },
  {
    id: "v1.wrapped.implicit-unwrap",
    cases: ["O06", "M:A12"],
    tags: { kind: "v1-unwrapped", state: "re-registered-over-wrapper" },
    // Needs ENSv1 registration after the wrapped name lapsed: only before the ENSv2 launch.
    unlaunched: true,
    prelaunch: Effect.fnUntraced(function*(c) {
      return yield* registerV1(c, {
        label: "w-reclaimed",
        owner: Accounts.alice,
        duration: durations.expired,
        controller: "wrapped"
      })
    }),
    afterTime: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, { label: "w-reclaimed", owner: Accounts.bob, duration: durations.active })

      return { ...name, owner: Accounts.bob.address, staleWrapperOwner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const registrant = yield* c.read(c.v1.baseRegistrar, "ownerOf", [labelId("w-reclaimed")])
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("registrant", registrant, Accounts.bob.address)
      yield* c.expect("registry owner", owner, Accounts.bob.address)
    })
  }
]
