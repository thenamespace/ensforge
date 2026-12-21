import * as Fuses from "@ensforge/contracts/Fuses"
import * as Effect from "effect/Effect"
import { namehash } from "viem"

import * as Accounts from "../../Accounts.ts"
import { registerV1, v1Subname, wrappedSubname, wrapperData } from "./builders/v1.ts"
import { days, durations } from "./durations.ts"
import { clockJump, type Fixture } from "./Fixture.ts"

const fuse = Fuses.nameWrapper

/**
 * Name states the `Wrapper` writes need beyond `wrapper` and `wrapperSubnames`: a child of an unlocked wrapped
 * parent, a locked child that expires before its parent, an unwrapped subname to wrap, and a `.eth` name registered
 * again over an expired wrapped one.
 */
export const wrapperWrites: ReadonlyArray<Fixture> = [
  {
    id: "wrapper.sub.unlocked-parent",
    cases: ["W02"],
    tags: { kind: "v1-wrapped", state: "registered", sub: "parent-controlled", parent: "unlocked" },
    // `w-plain.eth` (`v1.wrapped`) never burned `cannotUnwrap`, so it cannot emancipate its children.
    prelaunch: Effect.fnUntraced(function*(c) {
      const parentData = yield* wrapperData(c, "w-plain.eth")
      const sub = yield* wrappedSubname(c, {
        parent: "w-plain.eth",
        label: "free",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address,
        fuses: 0,
        expiry: parentData.expiry
      })

      return { name: sub.name, parent: "w-plain.eth", owner: Accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const data = yield* wrapperData(c, String(facts["name"]))
      const parentData = yield* wrapperData(c, "w-plain.eth")

      yield* c.expect("owner", data.owner, Accounts.bob.address)
      yield* c.expect("parent unlocked", parentData.fuses & fuse.cannotUnwrap, 0)
    })
  },
  {
    id: "wrapper.sub.short-locked",
    cases: ["W03"],
    tags: { kind: "v1-wrapped", state: "registered", sub: "locked", expiry: "before-parent" },
    // Locked under `w-parent.eth`, expiring 200 days after the build's clock jump: years before its parent.
    prelaunch: Effect.fnUntraced(function*(c) {
      const now = yield* c.clock.now
      const sub = yield* wrappedSubname(c, {
        parent: "w-parent.eth",
        label: "short",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address,
        fuses: fuse.parentCannotControl | fuse.cannotUnwrap,
        expiry: now + clockJump + days(BigInt("200"))
      })
      const data = yield* wrapperData(c, sub.name)

      return { name: sub.name, parent: "w-parent.eth", owner: Accounts.bob.address, expiry: data.expiry }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const data = yield* wrapperData(c, String(facts["name"]))
      const parentData = yield* wrapperData(c, "w-parent.eth")

      yield* c.expect("fuses", data.fuses, fuse.parentCannotControl | fuse.cannotUnwrap)
      yield* c.expect("before the parent", data.expiry < parentData.expiry, true)
    })
  },
  {
    id: "wrapper.unwrapped-sub",
    cases: ["W20", "M:D4"],
    tags: { kind: "v1-unwrapped", state: "registered", depth: "3", wrap: "needs-approval" },
    // Alice holds it in the registry, and has not approved the NameWrapper there.
    prelaunch: Effect.fnUntraced(function*(c) {
      const sub = yield* v1Subname(c, {
        parent: "v1-parent.eth",
        label: "towrap",
        parentOwner: Accounts.alice,
        owner: Accounts.alice.address
      })

      return { name: sub.name, owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])
      const approved = yield* c.read(c.v1.registry, "isApprovedForAll", [
        Accounts.alice.address,
        c.v1.nameWrapper.address
      ])

      yield* c.expect("owner", owner, Accounts.alice.address)
      yield* c.expect("wrapper approved", approved, false)
    })
  },
  {
    id: "wrapper.rewrap",
    cases: ["W21"],
    tags: { kind: "v1-unwrapped", state: "re-registered-over-wrapper", fuses: "stale-CT" },
    // Wrapped locked with `cannotTransfer`, expired, then registered again unwrapped by bob: ENSv1 registers after the
    // clock jump only before the ENSv2 launch.
    unlaunched: true,
    prelaunch: Effect.fnUntraced(function*(c) {
      return yield* registerV1(c, {
        label: "w-rewrap",
        owner: Accounts.alice,
        duration: durations.expired,
        controller: "wrapped",
        fuses: fuse.cannotUnwrap | fuse.cannotTransfer
      })
    }),
    afterTime: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, { label: "w-rewrap", owner: Accounts.bob, duration: durations.active })

      return { ...name, owner: Accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])
      const data = yield* wrapperData(c, String(facts["name"]))

      yield* c.expect("registry owner", owner, Accounts.bob.address)
      yield* c.expect("stale fuses cleared", data.fuses, 0)
    })
  }
]
