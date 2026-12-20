import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { type Address, isAddressEqual } from "viem"
import { getCode } from "viem/actions"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registry from "../../Registry.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { requireAddress } from "../address.ts"
import { fromViem } from "../errors/fromViem.ts"
import { grantsOf } from "../grants.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { make as makePlan } from "../plan/plan.ts"
import { subregistryUnchanged } from "../plan/precondition.ts"
import { randomSalt } from "../resolver/deploy.ts"
import { blockOf } from "../rpc/reader.ts"
import { make as makeWrite } from "../write/write.ts"
import { attachCalls, deployUserRegistry, parentLabel, requireNoSubregistry } from "./deploy.ts"
import { requireAttachable } from "./plans.ts"

const operation = "Registry.deploy"

/** @internal */
export const deploy = (
  options: Registry.deploy.Options
): Write.Write<Registry.deploy.Value, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation,
    contractKind: "registry",
    plan: Effect.fnUntraced(function*(context) {
      const parts = options.attachTo === undefined
        ? undefined
        : yield* Effect.fromResult(toParts(options.attachTo, { ...context.reader.context, operation }))
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts?.name } }

      const v2 = reader.ens.deployment.v2
      if (v2 === undefined) {
        return yield* new ConfigError.ConfigError({
          reason: new ConfigError.UnsupportedOnDeployment({ feature: "ENSv2 registries" }),
          ...reader.context
        })
      }
      // CREATE2 addresses depend on the account that deploys, so it must be known before sending.
      const signer = context.account
      if (signer === undefined) {
        return yield* new WalletError.WalletError({
          reason: new WalletError.AccountNotFound({ detail: "the registry's address depends on the account" }),
          ...reader.context
        })
      }

      const sender = (yield* context.sender) ?? signer
      const owner = options.owner === undefined
        ? signer
        : yield* Effect.fromResult(requireAddress(options.owner, "owner", reader.context))
      const grants = yield* grantsOf(options.grants ?? [], "registry", reader.context)
      // Attaching calls `setParent` on the new registry from the deploying account, which needs that root role.
      const attaching = parts !== undefined && !isAddressEqual(sender, owner)
        ? [{ account: sender, roleBitmap: Roles.registry.setParent }]
        : []
      const deployment = deployUserRegistry(v2, {
        deployer: sender,
        owners: [owner],
        emancipated: options.emancipated === true,
        salt: options.salt ?? randomSalt(),
        grants: [...grants, ...attaching]
      })

      // CREATE2 cannot deploy twice at one address. A random salt never collides; a chosen one may.
      if (options.salt !== undefined) {
        const code = yield* Effect.tryPromise({
          try: () => getCode(reader.client, { address: deployment.address, ...blockOf(reader) }),
          catch: (cause) =>
            fromViem(cause, { ...reader.context, contract: deployment.address, functionName: "eth_getCode" })
        })
        if (code !== undefined && code !== "0x") {
          return yield* new InputError.InputError({
            reason: new InputError.SaltTaken({
              address: deployment.address,
              detail: `attach it with \`Registry.attach({ name, registry: "${deployment.address}" })\``
            }),
            ...reader.context,
            contract: deployment.address
          })
        }
      }

      const steps: Array<Plan.Step> = [{ id: "deploy", description: "Deploy registry", calls: [deployment.call] }]
      const warnings: Array<Plan.Warning> = []
      if (parts !== undefined) {
        const loaded = yield* load(reader, parts)
        const holder = yield* requireAttachable(reader, loaded, sender)
        yield* Effect.fromResult(
          requireNoSubregistry({
            name: parts.name,
            current: loaded.state.subregistry,
            registry: deployment.address,
            replace: options.replace
          }, reader.context)
        )

        const { label, warnings: labelWarnings } = yield* parentLabel(reader, parts)
        warnings.push(...labelWarnings)
        steps.push({
          id: "attach",
          description: "Attach registry",
          calls: attachCalls({ ...holder, registry: deployment.address, label }),
          ...(label === undefined
            ? {}
            : { preconditions: [subregistryUnchanged(holder.parentRegistry, label, loaded.state.subregistry)] })
        })
      }

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: signer,
        steps,
        warnings,
        deploys: [{ contract: "registry", address: deployment.address }],
        touches: { names: parts === undefined ? [] : [parts.name], addresses: [] }
      })
    }),
    // A registry plan deploys exactly one registry.
    value: (plan): Registry.deploy.Value => ({ registry: plan.deploys[0]?.address as Address })
  })
