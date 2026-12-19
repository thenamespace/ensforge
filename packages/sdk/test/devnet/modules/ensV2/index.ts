import { SetupModule } from "devnet/effect"
import { aa } from "devnet/modules/aa"
import { tokens } from "devnet/modules/tokens"
import * as Effect from "effect/Effect"

import { sourceInputs } from "../../inputs.ts"
import { ensV1 } from "../ensV1/index.ts"
import { deployHca } from "./hca.ts"
import { deployMigration } from "./migration.ts"
import { deployRegistrar } from "./registrar.ts"
import { deployRegistries } from "./registries.ts"
import { deployResolution } from "./resolution.ts"
import { deployResolvers } from "./resolvers.ts"

/**
 * ENSv2 at contracts-v2 v2.0.2 on mainnet's build of each contract, as deployed before the launch: the registries,
 * resolvers, `.eth` registrar, migration controllers, HCA contracts and the Universal Resolver. The module's deployer
 * holds the registries until `cutover` hands them over. Rent is paid in the `USDC` and `DAI` of `tokens`, and HCAs run
 * on EntryPoint v0.7 from `aa`.
 *
 * @internal
 */
export const ensV2 = SetupModule.define()({
  name: "ensV2",
  identifier: "ensforge/ensV2",
  version: "1",
  dependsOn: [ensV1.ref, tokens.ref, aa.ref],
  inputs: sourceInputs(
    new URL("./", import.meta.url),
    new URL("../ensV1/dns.ts", import.meta.url),
    new URL("../../Artifact.ts", import.meta.url),
    new URL("../../accounts.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx) {
    const v1 = ctx.modules.ensV1
    const paymentTokens = { usdc: ctx.modules.tokens.USDC, dai: ctx.modules.tokens.DAI }

    const registries = yield* deployRegistries(ctx)
    const resolvers = yield* deployResolvers(ctx, { ...registries, v1 })
    const registrar = yield* deployRegistrar(ctx, { ...registries, paymentTokens, v1 })
    const migration = yield* deployMigration(ctx, { ...registries, ...resolvers, ...registrar, v1 })
    const hca = yield* deployHca(ctx, {
      ...registries,
      ...registrar,
      entryPoint: ctx.modules.aa.entryPoints["0.7"].address,
      v1
    })
    const resolution = yield* deployResolution(ctx, { ...registries, ...migration, ...hca, v1 })

    return {
      ...registries,
      ...resolvers,
      ...registrar,
      ...migration,
      ...resolution,
      hca,
      paymentTokens: { usdc: paymentTokens.usdc.address, dai: paymentTokens.dai.address }
    }
  })
})
