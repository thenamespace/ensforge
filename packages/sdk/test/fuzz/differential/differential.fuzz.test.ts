import { assert } from "@effect/vitest"
import { type Ensforge, PrimaryName, Records } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import { type Address, getAddress, isAddress, zeroAddress } from "viem"

import { mainnetClient } from "../../chain/reads/reads.test-utils.ts"
import { Mainnet } from "../../devnet/index.ts"
import { documented } from "./documented.ts"

// ensforge against viem's ENS actions over every seeded fixture: the ETH address and `url` text of each name, and the
// primary name of each address the fixtures record. Both read through the deployment's Universal Resolver.
DevnetTest.layer(Mainnet)("ensforge and viem", (it) => {
  it.effect(
    "read every fixture alike, apart from the documented differences",
    () =>
      Effect.gen(function*() {
        const { l1, layer } = yield* mainnetClient
        const reader = yield* Layer.build(layer)
        const universalResolverAddress = l1.ensV2.universalResolver.address
        const fixtures = yield* l1.fixtures.where({})
        // A value, `null` for no record, or `error`: any failure is alike, since the libraries' errors differ.
        const settle = (read: Effect.Effect<unknown, unknown>) =>
          Effect.map(Effect.exit(read), (exit) => {
            if (Exit.isFailure(exit)) return "error"

            const value = exit.value
            if (value === null || value === undefined || value === "" || value === zeroAddress) return null

            return typeof value === "string" && isAddress(value) ? getAddress(value) : String(value)
          })
        const compare = (
          key: string,
          ensforge: Effect.Effect<unknown, unknown, Ensforge.Ensforge>,
          viem: Effect.Effect<unknown, unknown>
        ) =>
          Effect.map(
            Effect.all([settle(ensforge.pipe(Effect.provideContext(reader))), settle(viem)]),
            ([ours, theirs]) => ours === theirs ? [] : [`${key}: ensforge ${ours}, viem ${theirs}`]
          )

        const names = yield* Effect.forEach(fixtures, ({ id, name }) =>
          Effect.all([
            compare(
              `${id} address`,
              Records.getAddress({ name }),
              l1.use((client) => client.getEnsAddress({ name, universalResolverAddress }))
            ),
            compare(
              `${id} url`,
              Records.getText({ name, key: "url" }),
              l1.use((client) => client.getEnsText({ name, key: "url", universalResolverAddress }))
            )
          ]), { concurrency: 8 })
        const addresses = [
          ...new Set(
            fixtures.flatMap(({ facts }) =>
              Object.values(facts).flatMap((fact) =>
                typeof fact === "string" && isAddress(fact) ? [getAddress(fact) as Address] : []
              )
            )
          )
        ]
        const primaries = yield* Effect.forEach(addresses, (address) =>
          compare(
            `primary ${address}`,
            PrimaryName.get({ address }),
            l1.use((client) => client.getEnsName({ address, universalResolverAddress }))
          ), { concurrency: 8 })

        const found = [...names.flat(2), ...primaries.flat()]
        const unexplained = found.filter((difference) => !Object.hasOwn(documented, difference.split(":")[0]!))
        const stale = Object.keys(documented).filter((key) =>
          !found.some((difference) => difference.startsWith(`${key}:`))
        )

        assert.deepStrictEqual(unexplained, [], "differences documented.ts does not list")
        assert.deepStrictEqual(stale, [], "documented differences that no longer occur")
      }),
    120_000
  )
})
