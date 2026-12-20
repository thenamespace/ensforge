import { Fuses } from "@ensforge/contracts"
import * as Effect from "effect/Effect"
import { namehash } from "viem"

import { accounts } from "../accounts.ts"
import { labelId } from "./builders/names.ts"
import { registerV1, wrappedSubname, wrapperData } from "./builders/v1.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

const fuse = Fuses.nameWrapper

/**
 * Names the end-to-end `Migration.migrate` tests move: an unwrapped name in grace, and a locked family whose
 * children belong to the parent's owner and to someone else.
 *
 * @internal
 */
export const migrationRuns: ReadonlyArray<Fixture> = [
  {
    id: "migration.run.grace",
    cases: ["T08"],
    tags: { kind: "v1-unwrapped", state: "grace" },
    // Premigration reserves it until its ENSv1 expiry plus 62 days, inside the 90-day grace: late in grace the
    // reservation has lapsed (M24).
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, { label: "mr-grace", owner: accounts.alice, duration: durations.v1Grace })

      return { ...name, owner: accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const expiry = yield* c.read(c.v1.baseRegistrar, "nameExpires", [labelId("mr-grace")])
      const now = yield* c.clock.now
      const manager = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("expired", expiry < now, true)
      yield* c.expect("manager", manager, accounts.alice.address)
    })
  },
  {
    id: "migration.run.family",
    cases: ["M20"],
    tags: { kind: "v1-wrapped", fuses: "CU", family: "locked-children" },
    // A locked parent with a locked child of the same owner, and a parent-controlled subname of bob's.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, {
        label: "mr-family",
        owner: accounts.alice,
        duration: durations.active,
        controller: "wrapped",
        fuses: fuse.cannotUnwrap
      })
      const { expiry } = yield* wrapperData(c, name.name)
      const child = yield* wrappedSubname(c, {
        parent: name.name,
        label: "kid",
        parentOwner: accounts.alice,
        owner: accounts.alice.address,
        fuses: fuse.parentCannotControl | fuse.cannotUnwrap,
        expiry
      })
      const controlled = yield* wrappedSubname(c, {
        parent: name.name,
        label: "sub",
        parentOwner: accounts.alice,
        owner: accounts.bob.address,
        fuses: 0,
        expiry
      })

      return { ...name, child: child.name, controlled: controlled.name }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const parent = yield* wrapperData(c, String(facts["name"]))
      const child = yield* wrapperData(c, String(facts["child"]))
      const controlled = yield* wrapperData(c, String(facts["controlled"]))

      yield* c.expect("parent owner", parent.owner, accounts.alice.address)
      yield* c.expect("child owner", child.owner, accounts.alice.address)
      yield* c.expect("child locked", (child.fuses & fuse.cannotUnwrap) !== 0, true)
      yield* c.expect("controlled owner", controlled.owner, accounts.bob.address)
    })
  }
]
