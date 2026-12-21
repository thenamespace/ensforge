import { type DevnetError, SetupModule } from "devnet/effect"
import { aa } from "devnet/modules/aa"
import { tokens } from "devnet/modules/tokens"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import type * as DevnetContracts from "../../../DevnetContracts.ts"
import type { ArtifactError } from "../../Artifact.ts"
import type { Factory } from "../../factory.ts"
import { sourceInputs } from "../../inputs.ts"
import { ensV1 } from "../ensV1/module.ts"
import { deployHca } from "./hca.ts"
import { deployMigration } from "./migration.ts"
import { deployRegistrar } from "./registrar.ts"
import { deployRegistries } from "./registries.ts"
import { deployResolution } from "./resolution.ts"
import { deployResolvers } from "./resolvers.ts"

/**
 * ENSv2 at contracts-v2 v2.0.2 on `network`'s build of each contract, as deployed before the launch: the registries,
 * resolvers, `.eth` registrar, migration controllers, HCA contracts and the Universal Resolver. The module's deployer
 * holds the registries until `cutover` hands them over. Rent is paid in the `USDC` and `DAI` of `tokens`, and HCAs run
 * on EntryPoint v0.7 from `aa`.
 */
export const ensV2: Factory<
  "ensV2",
  { readonly network: "mainnet" | "sepolia" },
  DevnetContracts.EnsV2,
  {},
  "aa" | "ensV1" | "tokens",
  ArtifactError | DevnetError.DevnetError
> = SetupModule.define()({
  name: "ensV2",
  identifier: "ensforge/ensV2",
  version: "1",
  options: Schema.Struct({ network: Schema.Literals(["mainnet", "sepolia"]) }),
  dependsOn: [ensV1.ref, tokens.ref, aa.ref],
  inputs: sourceInputs(
    new URL("./", import.meta.url),
    new URL("../ensV1/dns.ts", import.meta.url),
    new URL("../../Artifact.ts", import.meta.url),
    new URL("../../../Accounts.ts", import.meta.url),
    new URL("../../deployer.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx, { network }) {
    const v1 = ctx.modules.ensV1
    const paymentTokens = { usdc: ctx.modules.tokens.USDC, dai: ctx.modules.tokens.DAI }

    const registries = yield* deployRegistries(ctx, network)
    const resolvers = yield* deployResolvers(ctx, { ...registries, network, v1 })
    const registrar = yield* deployRegistrar(ctx, { ...registries, network, paymentTokens, v1 })
    const migration = yield* deployMigration(ctx, { ...registries, ...resolvers, ...registrar, network, v1 })
    const hca = yield* deployHca(ctx, {
      ...registries,
      ...registrar,
      entryPoint: ctx.modules.aa.entryPoints["0.7"].address,
      network,
      v1
    })
    const resolution = yield* deployResolution(ctx, { ...registries, ...migration, ...hca, network, v1 })

    const contracts: DevnetContracts.EnsV2 = {
      network,
      ...registries,
      ...resolvers,
      ...registrar,
      ...migration,
      ...resolution,
      hca,
      paymentTokens: { usdc: paymentTokens.usdc.address, dai: paymentTokens.dai.address }
    }

    return contracts
  })
})
