import * as Abis from "@ensforge/contracts/Abis"
import * as Fuses from "@ensforge/contracts/Fuses"
import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { type Address, encodeAbiParameters, getAbiItem, hexToBigInt, namehash, zeroAddress } from "viem"

import * as Accounts from "../../Accounts.ts"
import { factAddress } from "../../Fixtures.ts"
import { moduleDeployer } from "../deployer.ts"
import { labelId } from "./builders/names.ts"
import { setV1Records } from "./builders/records.ts"
import { registerV1, wrappedSubname } from "./builders/v1.ts"
import type * as Context from "./Context.ts"
import { days, durations } from "./durations.ts"
import type { Fixture } from "./Fixture.ts"

const [, { components: migrationFields }] =
  getAbiItem({ abi: Abis.v2.unlockedMigrationController, name: "finishERC1155Migration" }).inputs
/**
 * `abi.encode(LibMigration.Data)`, the migration controllers' transfer data: the struct `finishERC1155Migration` takes
 * a list of.
 */
export const migrationData = (label: string, owner: Address, resolver: Address) =>
  encodeAbiParameters([{ type: "tuple", components: migrationFields }], [{
    label,
    owner,
    subregistry: zeroAddress,
    resolver
  }])

// The text record `migration.wrapped-unlocked` keeps on its ENSv1 PublicResolver.
const wrappedUrl = "https://m-wrapped.example"

/**
 * Registers an ENSv1 `.eth` name and reserves it on ENSv2, as premigration (mainnet phase 2) does; migration then
 * claims it. Before the launch the ENSv2 deployer owns the BatchRegistrar.
 */
export const registerAndReserve = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly label: string
  readonly wrapped?: boolean
  readonly fuses?: number
}) {
  const v2 = yield* c.v2

  const name = yield* registerV1(c, {
    label: options.label,
    owner: Accounts.alice,
    duration: durations.active,
    ...(options.wrapped === true ? { controller: "wrapped" as const, fuses: options.fuses ?? 0 } : {})
  })
  yield* c.call(
    v2.batchRegistrar,
    "batchRegister",
    [zeroAddress, v2.ensV1Resolver.address, [options.label], [name.expiry + BigInt("1") + days(BigInt("62"))]],
    { account: moduleDeployer("ensV2") }
  )

  return name
})

/**
 * Checks that alice's `label.eth` migrated to ENSv2.
 */
export const checkMigrated = Effect.fnUntraced(function*(c: Context.Context, label: string) {
  const v2 = yield* c.v2

  const status = yield* c.read(v2.ethRegistry, "getStatus", [labelId(label)])
  yield* c.expect("status", status, 2)

  const owner = yield* c.read(v2.ethRegistry, "findOwner", [label])
  yield* c.expect("owner", owner, Accounts.alice.address)

  // Migrated names carry the "was reserved" role.
  const tokenId = yield* c.read(v2.ethRegistry, "findTokenId", [label])
  const marked = yield* c.read(v2.ethRegistry, "hasRoles", [
    tokenId,
    Roles.registry.wasReserved,
    Accounts.alice.address
  ])
  yield* c.expect("was reserved", marked, true)
})

/**
 * ENSv1 to ENSv2 migration: unwrapped, wrapped and unlocked, and locked with a locked child.
 */
export const migration: ReadonlyArray<Fixture> = [
  {
    id: "migration.unwrapped",
    cases: ["M:A20", "O27", "M06"],
    tags: { kind: "v2-migrated", from: "v1-unwrapped" },
    v2: true,
    launched: true,
    sepolia: true,
    prelaunch: (c) => registerAndReserve(c, { label: "m-unwrapped" }),
    postlaunch: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      yield* c.call(
        c.v1.baseRegistrar,
        "safeTransferFrom",
        [
          Accounts.alice.address,
          v2.unlockedMigrationController.address,
          labelId("m-unwrapped"),
          migrationData("m-unwrapped", Accounts.alice.address, factAddress(facts, "resolver"))
        ],
        { account: Accounts.alice }
      )

      return { owner: Accounts.alice.address }
    }),
    check: (c) => checkMigrated(c, "m-unwrapped")
  },
  {
    id: "migration.wrapped-unlocked",
    cases: ["M:A21"],
    tags: { kind: "v2-migrated", from: "v1-wrapped-unlocked" },
    v2: true,
    launched: true,
    sepolia: true,
    // Its records stay on the ENSv1 PublicResolver after the migration, for a copy to PublicResolverV2.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, { label: "m-wrapped", wrapped: true })
      yield* setV1Records(c, {
        resolver: name.resolver,
        node: name.node,
        from: Accounts.alice,
        records: { texts: { url: wrappedUrl } }
      })

      return { ...name, url: wrappedUrl }
    }),
    postlaunch: Effect.fnUntraced(function*(c, facts) {
      const v2 = yield* c.v2

      yield* c.call(
        c.v1.nameWrapper,
        "safeTransferFrom",
        [
          Accounts.alice.address,
          v2.unlockedMigrationController.address,
          BigInt(String(facts["node"])),
          BigInt("1"),
          migrationData("m-wrapped", Accounts.alice.address, factAddress(facts, "resolver"))
        ],
        { account: Accounts.alice }
      )

      return { owner: Accounts.alice.address }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      yield* checkMigrated(c, "m-wrapped")

      const url = yield* c.read(
        { address: factAddress(facts, "resolver"), abi: Abis.v1.publicResolver },
        "text",
        [namehash("m-wrapped.eth"), "url"]
      )
      yield* c.expect("url", url, wrappedUrl)
    })
  },
  {
    id: "migration.locked",
    cases: ["M:A22", "M07", "W38", "O28", "M09"],
    tags: { kind: "v2-migrated", from: "v1-locked" },
    v2: true,
    launched: true,
    // Sepolia's builds initialize the WrapperRegistry explicitly and grant a renew role.
    sepolia: true,
    // A locked parent with a locked, still unmigrated child: after migration the child keeps resolving through ENSv1
    // under the parent's new WrapperRegistry.
    prelaunch: Effect.fnUntraced(function*(c) {
      const name = yield* registerAndReserve(c, {
        label: "m-locked",
        wrapped: true,
        fuses: Fuses.nameWrapper.cannotUnwrap | Fuses.nameWrapper.cannotSetResolver
      })
      const [, , expiry] = yield* c.read(c.v1.nameWrapper, "getData", [hexToBigInt(name.node)])
      const child = yield* wrappedSubname(c, {
        parent: name.name,
        label: "child",
        parentOwner: Accounts.alice,
        owner: Accounts.bob.address,
        fuses: Fuses.nameWrapper.parentCannotControl | Fuses.nameWrapper.cannotUnwrap,
        expiry
      })

      return { ...name, child: child.name }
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
          migrationData("m-locked", Accounts.alice.address, factAddress(facts, "resolver"))
        ],
        { account: Accounts.alice }
      )
      const subregistry = yield* c.read(v2.ethRegistry, "getSubregistry", ["m-locked"])

      return { owner: Accounts.alice.address, wrapperRegistry: subregistry }
    }),
    check: Effect.fnUntraced(function*(c, facts) {
      yield* checkMigrated(c, "m-locked")
      yield* c.expect("wrapper registry mounted", facts["wrapperRegistry"] !== zeroAddress, true)
    })
  }
]
