import { Abis } from "@ensforge/contracts"
import { Name, Role, Wrapper } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { signerOn } from "../../chain/writes/writes.test-utils.ts"
import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import * as Arbitraries from "../arbitraries.ts"
import { propertyRuns, seed, timeoutFor } from "../budget.ts"

const options = { timeout: timeoutFor(propertyRuns, 200), arbitrary: { seed, runs: propertyRuns } }

DevnetTest.layer(Mainnet)("role and fuse bitmaps against the contracts", (it) => {
  // `v2.roles`: alice owns the name and carol holds `setResolver` on it; bob holds nothing.
  it.effect.prop(
    `Role.get and Role.has agree with EnhancedAccessControl.hasRoles (seed ${seed})`,
    {
      roles: Arbitraries.subsetOf(Object.keys(Role.registry) as Array<Role.RegistryName>),
      holder: Arbitraries.int(0, 2)
    },
    ({ holder, roles }) =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const { name } = yield* l1.fixtures.byId("v2.roles")
        const account = [accounts.alice, accounts.carol, accounts.bob][holder]!.address

        const held = yield* Role.get({ account, target: "registry", name }).pipe(Effect.provide(layer))
        const onChain = yield* l1.use((client) =>
          client.readContract({
            address: held.contract,
            abi: Abis.v2.permissionedRegistry,
            functionName: "hasRoles",
            args: [held.resource, Role.fromUnsafe(roles, "registry"), account]
          })
        )

        return Role.has(held.roles, roles, "registry") === onChain
      }),
    options
  )

  // Every wrapped `.eth` fixture, with and without fuses, in grace and expired.
  it.effect.prop(
    `Wrapper.getFuses and Wrapper.hasFuse agree with NameWrapper.allFusesBurned (seed ${seed})`,
    { fuses: Arbitraries.subsetOf(Object.keys(Wrapper.fuses) as Array<Wrapper.Fuse>), pick: Arbitraries.int(0, 999) },
    ({ fuses, pick }) =>
      Effect.gen(function*() {
        const { l1, layer } = yield* signerOn(accounts.alice)
        const wrapped = yield* l1.fixtures.where({ kind: "v1-wrapped" })
        const { name } = wrapped[pick % wrapped.length]!

        const data = yield* Wrapper.getFuses({ name }).pipe(Effect.provide(layer))
        const onChain = yield* l1.use((client) =>
          client.readContract({
            address: l1.ensV1.nameWrapper.address,
            abi: Abis.v1.nameWrapper,
            functionName: "allFusesBurned",
            args: [Name.namehashUnsafe(name), Wrapper.encodeFusesUnsafe(fuses)]
          })
        )

        return Wrapper.hasFuse(data?.fuses ?? 0, fuses) === onChain
      }),
    options
  )
})
