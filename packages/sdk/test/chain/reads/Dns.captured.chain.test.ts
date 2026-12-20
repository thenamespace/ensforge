import { assert } from "@effect/vitest"
import { Dns, Ensforge } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"
import { http } from "viem"

import { Captured } from "../../devnet/index.ts"
import { recordedGateways } from "../captured.test-utils.ts"

// A client on a captured network with its real deployment. The captured state holds only what the recorded
// resolutions read, and the gateways answer only the recorded lookups: the DNSSEC proofs of `ens.domains` (mainnet)
// and `gregskril.com` (Sepolia), as their DNS TLD resolvers asked for them.
const capturedClient = (network: "mainnet" | "sepolia") =>
  Effect.map(
    Devnet.chain(Captured, network),
    (chain) =>
      Ensforge.layer({ chain: chain.chain, transports: { [chain.chainId]: http(chain.rpcUrl) }, publicRpc: false })
  )

DevnetTest.layer(Captured)("DNS reads against mainnet's and Sepolia's real contracts and gateways", (it) => {
  it.layer(recordedGateways)((it) => {
    it.effect(
      "reads ENS1 records from real DNSSEC gateway proofs without verifying them, where resolution fails on-chain",
      () =>
        Effect.gen(function*() {
          const [mainnet, sepolia] = yield* Effect.all([capturedClient("mainnet"), capturedClient("sepolia")])

          const domains = yield* Dns.getOffchainResolver({ name: "ens.domains" }).pipe(Effect.provide(mainnet))
          const gregskril = yield* Dns.getOffchainResolver({ name: "gregskril.com" }).pipe(Effect.provide(sepolia))

          // `gregskril.com` names a resolver, though resolving it fails: its proof no longer verifies on-chain.
          assert.isNull(domains)
          assert.deepStrictEqual(gregskril, { resolver: "0x35b920d4329C5797727Af8b15358b43509e5E237", context: null })
        }),
      { meta: { cases: ["M:F3"] } }
    )
  })
})
