import { SetupModule } from "devnet/effect"
import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

import { sourceInputs } from "../../inputs.ts"
import { deployDns } from "./dns.ts"
import { deployRegistrars } from "./registrars.ts"
import { deployRegistry } from "./registry.ts"
import { deployResolvers } from "./resolvers.ts"

/**
 * ENSv1 at ens-contracts v1.7.0 as mainnet runs it, before the ENSv2 launch: the registries and root with the older
 * generations, the `.eth` registrar and controllers, the NameWrapper, the resolvers and the DNS contracts. `network`
 * picks the DNS contracts: mainnet's replacements of #583 and #585, or the v1.7.0 set Sepolia runs.
 *
 * @internal
 */
export const ensV1 = SetupModule.define()({
  name: "ensV1",
  identifier: "ensforge/ensV1",
  version: "1",
  options: Schema.Struct({ network: Schema.Literals(["mainnet", "sepolia"]) }),
  inputs: sourceInputs(
    new URL("./", import.meta.url),
    new URL("../../Artifact.ts", import.meta.url),
    new URL("../../accounts.ts", import.meta.url)
  ),
  setup: Effect.fnUntraced(function*(ctx, { network }) {
    const registry = yield* deployRegistry(ctx)
    const registrars = yield* deployRegistrars(ctx, registry)
    const resolvers = yield* deployResolvers(ctx, { ...registry, ...registrars })
    const dns = yield* deployDns(ctx, { network, registry: registry.registry, root: registry.root })

    return { ...registry, ...registrars, ...resolvers, ...dns }
  })
})
