import { assert } from "@effect/vitest"
import { VerifiableProxy } from "@ensforge/contracts"
import { Hca, Name, Records, Registration, Write } from "@ensforge/sdk/effect"
import { DevnetTest } from "devnet/vitest/effect"
import * as Effect from "effect/Effect"

import { toDeployment } from "../../devnet/deployment.ts"
import { Mainnet } from "../../devnet/index.ts"
import { passingWaits, registrant } from "../registration/registration.test-utils.ts"

const duration = Registration.years(1)

DevnetTest.layer(Mainnet)("Registration.register through Hca.route on the Mainnet devnet", (it) => {
  it.layer(DevnetTest.isolated(Mainnet), { buildPerTest: true })((it) => {
    // L41: through the HCA, `"owned"` is the HCA's own shared resolver, deployed by the HCA, so it holds every role
    // and a session can use it. G29: the next registration reuses it.
    it.effect(
      "registers names to the owner with the HCA's shared resolver, deployed once and reused",
      () =>
        Effect.gen(function*() {
          const { l1, layer, signer } = yield* registrant()
          const v2 = yield* Effect.fromNullishOr(toDeployment(l1).v2).pipe(Effect.orDie)

          const result = yield* Effect.gen(function*() {
            const hca = yield* Hca.predictAddress()
            const first = yield* passingWaits((onStep) =>
              Write.send(
                Registration.register({
                  names: "hca-shared-one.eth",
                  duration,
                  resolver: "owned",
                  records: { texts: { url: "https://hca.example" } }
                }),
                { via: Hca.route(), onStep }
              )
            )
            const second = yield* passingWaits((onStep) =>
              Write.send(Registration.register({ names: "hca-shared-two.eth", duration, resolver: "owned" }), {
                via: Hca.route(),
                onStep
              })
            )
            const names = yield* Effect.forEach(["hca-shared-one.eth", "hca-shared-two.eth"], (name) =>
              Name.get({ name }))
            const url = yield* Records.get({ name: "hca-shared-one.eth", texts: ["url"] })

            return { hca, first, second, names, url: url.texts.url }
          }).pipe(Effect.provide(layer))
          const shared = VerifiableProxy.predictAddress({
            factory: v2.verifiableFactories.resolvers,
            deployer: result.hca,
            salt: VerifiableProxy.ownedResolverSalt(result.hca)
          })

          assert.strictEqual(result.first.plan.account, result.hca)
          assert.include(
            result.first.plan.deploys.map(({ address }) =>
              address
            ),
            shared
          )
          assert.notInclude(result.second.plan.deploys.map(({ contract }) => contract), "resolver")
          assert.deepStrictEqual(result.names.map((state) => [state.owner, state.resolver]), [
            [signer.address, shared],
            [signer.address, shared]
          ])
          assert.strictEqual(result.url, "https://hca.example")
        }),
      { meta: { cases: ["G29"] } }
    )
  })
})
