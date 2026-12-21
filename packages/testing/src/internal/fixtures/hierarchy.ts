import * as Effect from "effect/Effect"
import { type Hex, isAddressEqual, keccak256, labelhash, namehash, stringToBytes } from "viem"

import * as Accounts from "../../Accounts.ts"
import type { Facts } from "../../Fixtures.ts"
import { hashedSubname, registerV1, v1Subname } from "./builders/v1.ts"
import type * as Context from "./Context.ts"
import { durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

const parent = "v1-hierarchy.eth"

// One registered parent for every hierarchy fixture, created by the first of them.
const ensureParent = Effect.fnUntraced(function*(c: Context.Context) {
  const owner = yield* c.read(c.v1.registry, "owner", [namehash(parent)])
  if (isAddressEqual(owner, Accounts.alice.address)) return

  yield* registerV1(c, { label: "v1-hierarchy", owner: Accounts.alice, duration: durations.active })
})

const checkOwner = (owner: Hex) =>
  Effect.fnUntraced(function*(c: Context.Context, facts: Facts) {
    const found = yield* c.read(c.v1.registry, "owner", [namehash(String(facts["name"]))])

    yield* c.expect("owner", found, owner)
  })

const hashed = (
  id: string,
  cases: ReadonlyArray<string>,
  tags: { readonly [axis: string]: string },
  hash: Hex,
  literal: string
): Fixture => ({
  id,
  cases,
  tags: { kind: "v1-unwrapped", ...tags },
  prelaunch: Effect.fnUntraced(function*(c) {
    yield* ensureParent(c)

    const sub = yield* hashedSubname(c, {
      parent,
      labelhash: hash,
      parentOwner: Accounts.alice,
      owner: Accounts.bob.address
    })

    return { name: sub.name, label: literal, owner: Accounts.bob.address }
  }),
  check: checkOwner(Accounts.bob.address)
})

/**
 * Label shapes and depths that only exist on chain by hash, or stress encoding.
 */
export const hierarchy: ReadonlyArray<Fixture> = [
  ...([
    ["hierarchy.label-63", "a".repeat(63), ["H02"]],
    ["hierarchy.label-64", "b".repeat(64), ["H02"]],
    ["hierarchy.label-255", "c".repeat(255), ["H01"]]
  ] as const).map(([id, label, cases]): Fixture => ({
    id,
    cases,
    tags: { kind: "v1-unwrapped", label: `${label.length}-bytes` },
    prelaunch: Effect.fnUntraced(function*(c) {
      yield* ensureParent(c)

      const sub = yield* v1Subname(c, { parent, label, parentOwner: Accounts.alice, owner: Accounts.bob.address })

      return { name: sub.name, owner: Accounts.bob.address }
    }),
    check: checkOwner(Accounts.bob.address)
  })),
  // A mainnet-style name registered as one label containing a dot, such as `8436.eth` as one label.
  hashed("hierarchy.label-with-dot", ["H04"], { label: "contains-dot" }, labelhash("8436.x"), "8436.x"),
  // The hash of the label's text: viem's `labelhash` would read the text as an encoded label and return `0xabab…`.
  hashed(
    "hierarchy.label-literal-hex",
    ["H05"],
    { label: "literal-encoded" },
    keccak256(stringToBytes(`[${"ab".repeat(32)}]`)),
    `[${"ab".repeat(32)}]`
  ),
  hashed("hierarchy.label-invalid-utf8", ["H06"], { label: "invalid-utf8" }, keccak256("0xff"), "0xff"),
  hashed("hierarchy.label-unknown", ["M:C6", "H10"], { label: "unknown" }, labelhash("never revealed by ensforge"), ""),
  // On chain by hash, but not normalized: readable only by node.
  hashed("hierarchy.label-unnormalized", ["L32", "M:C8"], { label: "unnormalized" }, labelhash("Nick"), "Nick"),
  {
    id: "hierarchy.depth-33",
    cases: ["H13"],
    tags: { kind: "v1-unwrapped", depth: "35" },
    prelaunch: Effect.fnUntraced(function*(c) {
      yield* ensureParent(c)

      let current = parent
      for (let level = 1; level <= 33; level++) {
        const sub = yield* v1Subname(c, {
          parent: current,
          label: `l${level}`,
          parentOwner: Accounts.alice,
          owner: Accounts.alice.address
        })
        current = sub.name
      }

      return { name: current, owner: Accounts.alice.address, labels: current.split(".").length }
    }),
    check: checkOwner(Accounts.alice.address)
  }
]
