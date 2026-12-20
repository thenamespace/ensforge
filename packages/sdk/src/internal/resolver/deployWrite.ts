import * as Effect from "effect/Effect"
import { type Address, getAddress, isAddress, maxUint256 } from "viem"
import { getCode } from "viem/actions"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Resolver from "../../Resolver.ts"
import * as Role from "../../Role.ts"
import * as WalletError from "../../WalletError.ts"
import type * as Write from "../../Write.ts"
import { fromViem } from "../errors/fromViem.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { requireRegistered, setResolverCall } from "../name/write.ts"
import { authorize } from "../permission/check.ts"
import { permissionExplainer } from "../permission/explainer.ts"
import { make as makePlan } from "../plan/plan.ts"
import { recordCalls } from "../records/write/calls.ts"
import { blockOf, type Reader } from "../rpc/reader.ts"
import { make as makeWrite } from "../write/write.ts"
import { deployPermissionedResolver, type Grant, randomSalt, writersOf } from "./deploy.ts"

const operation = "Resolver.deploy"

const requireAddress = (reader: Reader, input: string, argument: string) =>
  isAddress(input) ? Effect.succeed(getAddress(input)) : Effect.fail(
    new InputError.InputError({
      reason: new InputError.InvalidAddress({ input, detail: `\`${argument}\` is not an address` }),
      ...reader.context
    })
  )

/** @internal */
export const deploy = (
  options: Resolver.deploy.Options
): Write.Write<Resolver.deploy.Value, EnsforgeError.EnsforgeError> =>
  makeWrite({
    operation,
    contractKind: "resolver",
    explain: options.name === undefined ? [] : [permissionExplainer(options.name, ["setResolver"])],
    plan: Effect.fnUntraced(function*(context) {
      const parts = options.name === undefined
        ? undefined
        : yield* Effect.fromResult(toParts(options.name, { ...context.reader.context, operation }))
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts?.name } }

      const v2 = reader.ens.deployment.v2
      if (v2 === undefined) {
        return yield* new ConfigError.ConfigError({
          reason: new ConfigError.UnsupportedOnDeployment({ feature: "PermissionedResolvers" }),
          ...reader.context
        })
      }
      // CREATE2 addresses depend on the account that deploys, so it must be known before sending.
      const signer = context.account
      if (signer === undefined) {
        return yield* new WalletError.WalletError({
          reason: new WalletError.AccountNotFound({ detail: "the resolver's address depends on the account" }),
          ...reader.context
        })
      }
      if (options.records !== undefined && options.name === undefined) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "records",
            detail: "records need the `name` they are for"
          }),
          ...reader.context
        })
      }

      // Through a route, the route's account sends `deployProxy` (H5): the address and the grants follow it.
      const sender = (yield* context.sender) ?? signer
      const owner = options.owner === undefined ? signer : yield* requireAddress(reader, options.owner, "owner")
      const grants = yield* Effect.forEach(options.grants ?? [], (grant) =>
        Effect.gen(function*(): Effect.fn.Return<Grant, EnsforgeError.EnsforgeError> {
          const account = yield* requireAddress(reader, grant.account, "grants.account")
          if (typeof grant.roles !== "bigint") {
            return { account, roleBitmap: yield* Effect.fromResult(Role.from(grant.roles, "resolver")) }
          }
          if (grant.roles < BigInt(0) || grant.roles > maxUint256) {
            return yield* new InputError.InputError({
              reason: new InputError.InvalidRoles({ input: grant.roles, detail: "a role bitmap is a uint256" }),
              ...reader.context
            })
          }

          return { account, roleBitmap: grant.roles }
        }))

      const records = parts === undefined || options.records === undefined
        ? []
        : yield* recordCalls(parts, options.records, { keying: "name" }, reader.context)
      const deployment = deployPermissionedResolver(v2, {
        deployer: sender,
        writers: writersOf(sender, owner, signer),
        grants,
        salt: options.salt ?? randomSalt(),
        records
      })

      // CREATE2 cannot deploy twice at one address. A random salt never collides; a chosen one may.
      if (options.salt !== undefined) {
        const code = yield* Effect.tryPromise({
          try: () =>
            getCode(reader.client, { address: deployment.address, ...blockOf(reader) }),
          catch: (cause) =>
            fromViem(cause, { ...reader.context, contract: deployment.address, functionName: "eth_getCode" })
        })
        if (code !== undefined && code !== "0x") {
          return yield* new InputError.InputError({
            reason: new InputError.SaltTaken({
              address: deployment.address,
              detail: `point the name at it with \`Resolver.set({ name, resolver: "${deployment.address}" })\``
            }),
            ...reader.context,
            contract: deployment.address
          })
        }
      }

      const steps: Array<Plan.Step> = [{ id: "deploy", description: "Deploy resolver", calls: [deployment.call] }]
      if (parts !== undefined) {
        const loaded = yield* load(reader, parts)
        yield* requireRegistered(reader, loaded)
        yield* authorize(reader, loaded, sender, ["setResolver"])
        steps.push({
          id: "resolver",
          description: "Set resolver",
          calls: [yield* setResolverCall(reader, loaded, deployment.address)]
        })
      }

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: signer,
        steps,
        deploys: [{ contract: "resolver", address: deployment.address }],
        touches: { names: parts === undefined ? [] : [parts.name], addresses: [] }
      })
    }),
    // A resolver plan deploys exactly one resolver.
    value: (plan): Resolver.deploy.Value => ({ resolver: plan.deploys[0]?.address as Address })
  })
