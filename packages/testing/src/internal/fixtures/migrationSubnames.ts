import * as Fuses from "@ensforge/contracts/Fuses"
import * as Effect from "effect/Effect"
import { labelhash, namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { registerV1, v1Subname, wrappedSubname, wrapperData } from "./builders/v1.ts"
import { days, durations } from "./durations.ts"
import { clockJump, type Fixture } from "./Fixture.ts"
import { registerAndReserve } from "./migration.ts"

const fuse = Fuses.nameWrapper

// alice's unwrapped `<label>.eth` with alice's `sub`, bob's `deep.sub` and alice's `unheard`, created by labelhash.
// bigname learns `sub` and `deep` from ENSv2 registrations elsewhere, and never `unheard`. The services lane runs its
// files on one chain without reverts, so each test that discovers or migrates such a tree gets its own.
const hiddenLabelTree = (
  options: { readonly id: string; readonly label: string; readonly cases: ReadonlyArray<string> }
) =>
  ({
    id: options.id,
    cases: options.cases,
    tags: { kind: "v1-unwrapped", subnames: "hidden-label", depth: "3" },
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerV1(c, { label: options.label, owner: Accounts.alice, duration: durations.active })
      const sub = yield* v1Subname(c, {
        parent: name.name,
        label: "sub",
        parentOwner: Accounts.alice,
        owner: Accounts.alice.address
      })
      const deep = yield* v1Subname(c, {
        parent: sub.name,
        label: "deep",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address
      })
      const hidden = yield* v1Subname(c, {
        parent: name.name,
        label: "unheard",
        parentOwner: Accounts.alice,
        owner: Accounts.alice.address
      })

      return { name: name.name, owner: Accounts.alice.address, sub: sub.name, deep: deep.name, hidden: hidden.name }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const owner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["deep"]))])

      yield* c.expect("deep owner", owner, Accounts.bob.address)
    })
  }) satisfies Fixture

/**
 * ENSv1 names whose subnames a migration recreates on ENSv2: an unwrapped tree several levels deep, two trees with a
 * subname bigname knows only by its labelhash, a locked family with every kind of child, a locked name that burned
 * `cannotCreateSubdomain`, and a locked name with an abandoned emancipated child.
 */
export const migrationSubnames: ReadonlyArray<Fixture> = [
  hiddenLabelTree({ id: "migration.sub.discovered", label: "ms-discovered", cases: ["M22"] }),
  hiddenLabelTree({ id: "migration.sub.hidden", label: "ms-hidden", cases: ["M15"] }),
  {
    id: "migration.sub.tree",
    cases: ["M19"],
    tags: { kind: "v1-unwrapped", subnames: "tree" },
    v2: true,
    launched: true,
    // alice's name, with bob's `a`, carol's `b.a` below it, and alice's own `c`.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, { label: "ms-tree" })
      const a = yield* v1Subname(c, {
        parent: name.name,
        label: "a",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address
      })
      const b = yield* v1Subname(c, {
        parent: a.name,
        label: "b",
        parentOwner: Accounts.bob,
        owner: Accounts.carol.address
      })
      const own = yield* v1Subname(c, {
        parent: name.name,
        label: "c",
        parentOwner: Accounts.alice,
        owner: Accounts.alice.address
      })

      return { ...name, owner: Accounts.alice.address, a: a.name, b: b.name, c: own.name }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const b = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["b"]))])

      yield* c.expect("b.a owner", b, Accounts.carol.address)
    })
  },
  {
    id: "migration.sub.locked",
    cases: ["M20", "M09", "T14", "W38", "M:A10"],
    tags: { kind: "v1-wrapped", fuses: "CU", subnames: "every-kind" },
    v2: true,
    launched: true,
    // alice's locked name with bob's parent-controlled `ctl`; bob's emancipated `stale`, unwrapped by bob, whose
    // NameWrapper data keeps PARENT_CANNOT_CONTROL; alice's locked `ext` with CAN_EXTEND_EXPIRY; and bob's detached
    // (emancipated, not locked) `det` with carol's wrapped `x` below it.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, { label: "ms-locked", wrapped: true, fuses: fuse.cannotUnwrap })
      const { expiry } = yield* wrapperData(c, name.name)
      const child = (label: string, owner: typeof Accounts.alice, fuses: number) =>
        wrappedSubname(c, {
          parent: name.name,
          label,
          parentOwner: Accounts.alice,
          owner: owner.address,
          fuses,
          expiry
        })

      const ctl = yield* child("ctl", Accounts.bob, 0)
      const stale = yield* child("stale", Accounts.bob, fuse.parentCannotControl)
      yield* c.call(c.v1.nameWrapper, "unwrap", [name.node, labelhash("stale"), Accounts.bob.address], {
        account: Accounts.bob
      })
      const ext = yield* child(
        "ext",
        Accounts.alice,
        fuse.parentCannotControl | fuse.cannotUnwrap | fuse.canExtendExpiry
      )
      const det = yield* child("det", Accounts.bob, fuse.parentCannotControl)
      const x = yield* wrappedSubname(c, {
        parent: det.name,
        label: "x",
        parentOwner: Accounts.bob,
        owner: Accounts.carol.address,
        fuses: 0,
        expiry
      })

      return {
        ...name,
        owner: Accounts.alice.address,
        ctl: ctl.name,
        stale: stale.name,
        ext: ext.name,
        det: det.name,
        x: x.name
      }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const stale = yield* wrapperData(c, String(facts["stale"]))
      const staleOwner = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["stale"]))])
      const x = yield* wrapperData(c, String(facts["x"]))

      yield* c.expect("stale fuses", stale.fuses, fuse.parentCannotControl)
      yield* c.expect("stale owner", staleOwner, Accounts.bob.address)
      yield* c.expect("x owner", x.owner, Accounts.carol.address)
    })
  },
  {
    id: "migration.sub.no-create",
    cases: ["M21"],
    tags: { kind: "v1-wrapped", fuses: "CU|CCS", subnames: "controlled" },
    v2: true,
    launched: true,
    // bob's parent-controlled `kid` was created before alice burned `cannotCreateSubdomain`.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, { label: "ms-nocreate", wrapped: true, fuses: fuse.cannotUnwrap })
      const { expiry } = yield* wrapperData(c, name.name)
      const kid = yield* wrappedSubname(c, {
        parent: name.name,
        label: "kid",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address,
        fuses: 0,
        expiry
      })
      yield* c.call(c.v1.nameWrapper, "setFuses", [name.node, fuse.cannotCreateSubdomain], { account: Accounts.alice })

      return { ...name, owner: Accounts.alice.address, kid: kid.name }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const { fuses } = yield* wrapperData(c, String(facts["name"]))

      yield* c.expect("cannotCreateSubdomain", (fuses & fuse.cannotCreateSubdomain) !== 0, true)
    })
  },
  {
    id: "migration.sub.abandoned",
    cases: ["O29"],
    tags: { kind: "v1-wrapped", fuses: "CU", sub: "abandoned-emancipated" },
    v2: true,
    launched: true,
    // Sepolia runs contracts-v2 v2.0.2's WrapperRegistry, which refuses the abandoned child until its expiry.
    sepolia: true,
    // bob's emancipated `gone` was unwrapped and its registry owner cleared; the NameWrapper keeps its fuses until 60
    // days after the build's clock jump.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, { label: "ms-abandon", wrapped: true, fuses: fuse.cannotUnwrap })
      const now = yield* c.clock.now
      const gone = yield* wrappedSubname(c, {
        parent: name.name,
        label: "gone",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address,
        fuses: fuse.parentCannotControl,
        expiry: now + clockJump + days(BigInt("60"))
      })
      yield* c.call(c.v1.nameWrapper, "unwrap", [name.node, labelhash("gone"), Accounts.bob.address], {
        account: Accounts.bob
      })
      yield* c.call(c.v1.registry, "setOwner", [gone.node, zeroAddress], { account: Accounts.bob })

      return { ...name, owner: Accounts.alice.address, child: gone.name }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const child = yield* wrapperData(c, String(facts["child"]))

      yield* c.expect("stale fuses", child.fuses, fuse.parentCannotControl)
    })
  }
]
