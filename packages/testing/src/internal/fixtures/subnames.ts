import * as Fuses from "@ensforge/contracts/Fuses"
import * as Effect from "effect/Effect"
import { hexToBigInt, labelhash, namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import { wrappedSubname } from "./builders/v1.ts"
import { days } from "./durations.ts"
import { clockJump, type Fixture } from "./Fixture.ts"
import { checkMigrated, migrationData, registerAndReserve } from "./migration.ts"

/**
 * Subname states the subname writes need beyond the wrapper's: an abandoned emancipated child under a migrated
 * locked parent (D9.5).
 */
export const subnames: ReadonlyArray<Fixture> = [
  {
    id: "subname.abandoned",
    cases: ["O29"],
    tags: { kind: "v2-migrated", from: "v1-locked", sub: "abandoned-emancipated" },
    v2: true,
    launched: true,
    // Sepolia runs contracts-v2 v2.0.2's WrapperRegistry (`b3f3a9c`), mainnet the build before it.
    sepolia: true,
    // Its emancipated child's holder unwrapped it and cleared its registry owner, so it looks free, but the
    // NameWrapper still records it as emancipated until its expiry, 60 days after the build's clock jump. A
    // contracts-v2 v2.0.2 WrapperRegistry refuses it until then; mainnet's earlier build registers it.
    prelaunch: Effect.fnUntraced(function*(c) {
      const parent = yield* registerAndReserve(c, {
        label: "s-locked",
        wrapped: true,
        fuses: Fuses.nameWrapper.cannotUnwrap
      })
      const now = yield* c.clock.now
      const child = yield* wrappedSubname(c, {
        parent: parent.name,
        label: "abandoned",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address,
        fuses: Fuses.nameWrapper.parentCannotControl,
        expiry: now + clockJump + days(BigInt("60"))
      })
      yield* c.call(c.v1.nameWrapper, "unwrap", [parent.node, labelhash("abandoned"), Accounts.bob.address], {
        account: Accounts.bob
      })
      yield* c.call(c.v1.registry, "setOwner", [child.node, zeroAddress], { account: Accounts.bob })

      return { ...parent, child: child.name }
    }),
    postlaunch: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      yield* c.call(
        c.v1.nameWrapper,
        "safeTransferFrom",
        [
          Accounts.alice.address,
          v2.lockedMigrationController.address,
          BigInt(String(facts["node"])),
          BigInt("1"),
          migrationData("s-locked", Accounts.alice.address, factAddress(facts, "resolver"))
        ],
        { account: Accounts.alice }
      )

      return { owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      const child = String(facts["child"])
      const [, fuses] = yield* c.read(c.v1.nameWrapper, "getData", [hexToBigInt(namehash(child))])
      const registryOwner = yield* c.read(c.v1.registry, "owner", [namehash(child)])

      yield* checkMigrated(c, "s-locked")
      yield* c.expect("registry owner", registryOwner, zeroAddress)
      yield* c.expect("stale fuses", fuses, Fuses.nameWrapper.parentCannotControl)
    })
  }
]
