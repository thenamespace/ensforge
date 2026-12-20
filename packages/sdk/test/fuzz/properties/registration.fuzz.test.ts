import { Abis } from "@ensforge/contracts"
import { Name, Registration, Write } from "@ensforge/sdk/effect"
import { Devnet } from "devnet/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Arbitrary from "effect/Arbitrary"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"
import { type Abi, type Address, decodeFunctionData, type Hex } from "viem"

import { funds } from "../../chain/registration/registration.test-utils.ts"
import { signerOn } from "../../chain/writes/writes.test-utils.ts"
import { accounts } from "../../devnet/accounts.ts"
import { Mainnet } from "../../devnet/index.ts"
import * as Arbitraries from "../arbitraries.ts"
import { propertyRuns, seed, timeoutFor } from "../budget.ts"

// Every contract a registration plan calls, to decode its calls by name.
const planAbi = [...Abis.v2.ethRegistrar, ...Abis.v2.verifiableFactory, ...Abis.shared.erc20] as Abi

DevnetTest.layer(Mainnet)("registration commitments against ETHRegistrar", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    it.effect.prop(
      `Registration.makeCommitment agrees with ETHRegistrar.makeCommitment (seed ${seed})`,
      {
        label: Arbitraries.label,
        owner: Arbitraries.holder,
        secret: Arbitraries.bytes32,
        subregistry: Arbitraries.address,
        resolver: Arbitraries.address,
        // Up to the 100 years ensforge accepts.
        duration: Arbitrary.schema(
          Schema.BigInt.check(Schema.isBetweenBigInt({ minimum: 1n, maximum: 3_153_600_000n }))
        ),
        referrer: Arbitraries.bytes32
      },
      (input) =>
        Effect.gen(function*() {
          const l1 = yield* Devnet.chain(Mainnet, "l1")
          const name = `${input.label}.eth`

          const commitment = yield* Effect.fromResult(Registration.makeCommitment({ ...input, name }))
          const onChain = yield* l1.use((client) =>
            client.readContract({
              address: l1.ensV2.ethRegistrar.address,
              abi: Abis.v2.ethRegistrar,
              functionName: "makeCommitment",
              args: [
                Name.parseUnsafe(name).label,
                input.owner,
                input.secret,
                input.subregistry,
                input.resolver,
                input.duration,
                input.referrer
              ]
            })
          )

          return commitment === onChain
        }),
      { timeout: timeoutFor(propertyRuns, 100), arbitrary: { seed, runs: propertyRuns } }
    )

    // A plan commits before the resolver it registers with exists: the commitment must be the one ETHRegistrar
    // recomputes from the register call, and the resolver the address VerifiableFactory deploys to.
    it.effect.prop(
      `register plans commit to their register call and their resolver's address (seed ${seed})`,
      {
        // Labels under three characters are refused, which is not the point here.
        label: Arbitrary.filter(Arbitraries.label, (label) => [...Name.normalizeUnsafe(label)].length >= 3),
        owner: Arbitraries.holder,
        secret: Arbitraries.bytes32,
        referrer: Arbitraries.bytes32,
        years: Arbitraries.int(1, 3),
        token: Arbitraries.int(0, 1)
      },
      (input) =>
        Effect.gen(function*() {
          const { l1, layer } = yield* signerOn(accounts.alice)
          const { dai, usdc } = l1.ensV2.paymentTokens
          yield* l1.fund({ address: accounts.alice.address, tokens: { [usdc]: funds, [dai]: funds } })

          const plan = yield* Write.prepare(Registration.register({
            names: `${input.label}.eth`,
            duration: Registration.years(input.years),
            owner: input.owner,
            secret: input.secret,
            referrer: input.referrer,
            paymentToken: input.token === 0 ? "usdc" : "dai"
          })).pipe(Effect.provide(layer))
          const calls = plan.steps.flatMap((step) => step.calls).map((call) => ({
            to: call.to,
            decoded: decodeFunctionData({ abi: planAbi, data: call.data })
          }))
          const find = (functionName: string) => calls.find((call) => call.decoded.functionName === functionName)
          const commit = find("commit")
          const deploy = find("deployProxy")
          const register = find("register")
          if (commit === undefined || deploy === undefined || register === undefined) return false

          // The calls are found by name in a merged ABI, so their arguments are known only by these signatures.
          const [, salt] = Schema.decodeUnknownSync(Schema.Tuple([Schema.String, Schema.BigInt, Schema.String]))(
            deploy.decoded.args
          )
          const [label, owner, secret, subregistry, resolver, duration, , referrer] = register.decoded
            .args as readonly [string, Address, Hex, Address, Address, bigint, Address, Hex]
          const [predicted, commitment] = yield* l1.use((client) =>
            Promise.all([
              client.readContract({
                address: deploy.to,
                abi: Abis.v2.verifiableFactory,
                functionName: "predictProxyAddress",
                args: [accounts.alice.address, salt]
              }),
              client.readContract({
                address: register.to,
                abi: Abis.v2.ethRegistrar,
                functionName: "makeCommitment",
                args: [label, owner, secret, subregistry, resolver, duration, referrer]
              })
            ])
          )

          return predicted === resolver && owner === input.owner && commitment === commit.decoded.args?.[0]
        }),
      { timeout: timeoutFor(propertyRuns, 300), arbitrary: { seed, runs: propertyRuns } }
    )
  })
})
