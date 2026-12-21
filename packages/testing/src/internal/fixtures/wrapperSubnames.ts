import * as Fuses from "@ensforge/contracts/Fuses"
import * as Effect from "effect/Effect"
import { labelhash, namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { registerV1, v1Subname, wrapName, wrappedSubname, wrapperData } from "./builders/v1.ts"
import { days, durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

const fuse = Fuses.nameWrapper

// The locked parent (`v1.wrapped.locked` in `wrapper`) of the wrapped subnames: children can be emancipated only
// under a locked parent.
const parent = "w-parent.eth"

const subname = (
  id: string,
  label: string,
  childFuses: number,
  expiry: "parent" | "short",
  cases: ReadonlyArray<string>,
  tags: { readonly [axis: string]: string }
): Fixture => ({
  id,
  cases,
  tags: { kind: "v1-wrapped", ...tags },
  prelaunch: Effect.fnUntraced(function*(c) {
    const parentData = yield* wrapperData(c, parent)
    const now = yield* c.clock.now

    const sub = yield* wrappedSubname(c, {
      parent,
      label,
      parentOwner: Accounts.alice,
      owner: Accounts.bob.address,
      fuses: childFuses,
      // A short expiry passes during the build's clock jump while the parent stays registered.
      expiry: expiry === "parent" ? parentData.expiry : now + days(BigInt("1"))
    })
    const data = yield* wrapperData(c, sub.name)

    return { name: sub.name, parent, owner: Accounts.bob.address, fuses: data.fuses, expiry: data.expiry }
  }),
  check: Effect.fnUntraced(function*(c, facts) {
    const data = yield* wrapperData(c, String(facts["name"]))
    const expired = data.expiry < (yield* c.clock.now)
    // Expiry clears an emancipated name's owner; a parent-controlled one keeps it (W09).
    const ownerCleared = expired && (childFuses & fuse.parentCannotControl) !== 0

    yield* c.expect("expired", expired, expiry === "short")
    yield* c.expect("owner", data.owner, ownerCleared ? zeroAddress : Accounts.bob.address)
    yield* c.expect("fuses", data.fuses, expired ? 0 : childFuses)
  })
})

/**
 * The NameWrapper's subnames: parent-controlled, emancipated and locked children of `w-parent.eth`, their expiry, and
 * trees that mix wrapped and unwrapped names.
 */
export const wrapperSubnames: ReadonlyArray<Fixture> = [
  subname("v1.wrapped.sub", "controlled", 0, "parent", ["M:A9", "O10", "M:D8", "A07"], {
    state: "registered",
    sub: "parent-controlled"
  }),
  subname("v1.wrapped.sub.emancipated", "emancipated", fuse.parentCannotControl, "parent", ["M:A10", "A08", "W06"], {
    state: "registered",
    sub: "emancipated"
  }),
  subname(
    "v1.wrapped.sub.locked",
    "locked",
    fuse.parentCannotControl | fuse.cannotUnwrap,
    "parent",
    ["M:A11", "W03", "W04"],
    { state: "registered", sub: "locked" }
  ),
  subname(
    "v1.wrapped.sub.can-extend",
    "extendable",
    fuse.parentCannotControl | fuse.cannotUnwrap | fuse.canExtendExpiry,
    "parent",
    ["W14", "W38"],
    { state: "registered", sub: "can-extend-expiry" }
  ),
  subname("v1.wrapped.sub.expired-emancipated", "lapsed", fuse.parentCannotControl, "short", ["W05", "W01", "W10"], {
    state: "expired",
    sub: "emancipated"
  }),
  subname("v1.wrapped.sub.expired", "stale", 0, "short", ["W09", "M:A12"], {
    state: "expired",
    sub: "parent-controlled"
  }),
  {
    id: "v1.wrapped.sub.unwrapped-parent",
    cases: ["O10", "O09"],
    tags: { kind: "v1-wrapped", state: "registered", parent: "unwrapped" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const parentName = yield* registerV1(c, {
        label: "w-loose-parent",
        owner: Accounts.alice,
        duration: durations.active
      })
      const sub = yield* v1Subname(c, {
        parent: parentName.name,
        label: "wrapped",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address
      })
      yield* wrapName(c, { name: sub.name, owner: Accounts.bob })

      return { name: sub.name, parent: parentName.name, owner: Accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const data = yield* wrapperData(c, String(facts["name"]))
      const registryOwner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("wrapper owner", data.owner, Accounts.bob.address)
      yield* c.expect("registry owner", registryOwner, c.v1.nameWrapper.address)
    })
  },
  {
    id: "v1.unwrapped.sub.wrapped-parent",
    cases: ["O11"],
    tags: { kind: "v1-unwrapped", state: "registered", parent: "wrapped" },
    // Created wrapped under a wrapped parent, then unwrapped by its owner.
    prelaunch: Effect.fnUntraced(function*(c) {
      const parentName = yield* registerV1(c, {
        label: "w-tight-parent",
        owner: Accounts.alice,
        duration: durations.active,
        controller: "wrapped"
      })
      const parentData = yield* wrapperData(c, parentName.name)
      const sub = yield* wrappedSubname(c, {
        parent: parentName.name,
        label: "plain",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address,
        fuses: 0,
        expiry: parentData.expiry
      })
      yield* c.call(c.v1.nameWrapper, "unwrap", [parentName.node, labelhash("plain"), Accounts.bob.address], {
        account: Accounts.bob
      })

      return { name: sub.name, parent: parentName.name, owner: Accounts.bob.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

      yield* c.expect("registry owner", owner, Accounts.bob.address)
    })
  }
]
