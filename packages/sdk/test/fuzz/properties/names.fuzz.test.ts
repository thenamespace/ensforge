import { Abis } from "@ensforge/contracts"
import { Name } from "@ensforge/sdk"
import { NameArbitrary } from "@ensforge/testing"
import { Mainnet } from "@ensforge/testing/EnsDevnet"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { propertyRuns, seed, timeoutFor } from "../budget.ts"

DevnetTest.layer(Mainnet)("names against the Universal Resolver", (it) => {
  // The Universal Resolver decodes a DNS-encoded name with NameCoder and namehashes it on chain. Encoded
  // `[labelhash]` labels are left out: NameCoder hashes their bracketed text, while ENSIP-1 names (and ensforge)
  // read them as the hash, so no DNS encoding of an unknown label reaches its node.
  it.effect.prop(
    `Name.dnsEncode and Name.namehash agree with NameCoder (seed ${seed})`,
    { name: NameArbitrary.name },
    ({ name }) =>
      Effect.gen(function*() {
        const l1 = yield* Devnet.chain(Mainnet, "l1")

        const [, node] = yield* l1.use((client) =>
          client.readContract({
            address: l1.ensV2.universalResolver.address,
            abi: Abis.shared.universalResolverFindResolver,
            functionName: "findResolver",
            args: [Name.dnsEncodeUnsafe(name)]
          })
        )

        return node === Name.namehashUnsafe(name)
      }),
    { timeout: timeoutFor(propertyRuns, 100), arbitrary: { seed, runs: propertyRuns } }
  )
})
