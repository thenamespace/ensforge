import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { encodeFunctionData, getAddress, isAddress, isAddressEqual, sliceHex, zeroHash } from "viem"
import { getStorageAt } from "viem/actions"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Resolver from "../../Resolver.ts"
import type * as Write from "../../Write.ts"
import { fromViem } from "../errors/fromViem.ts"
import { load } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { make as makePlan } from "../plan/plan.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import { blockOf } from "../rpc/reader.ts"
import { make as makeWrite } from "../write/write.ts"
import { requirePermissionedResolver } from "./permissioned.ts"

const operation = "Resolver.upgrade"

// ERC-1967's implementation slot: `bytes32(uint256(keccak256("eip1967.proxy.implementation")) - 1)`.
const implementationSlot = "0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc"

/** @internal */
export const upgrade = (options: Resolver.upgrade.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    operation,
    contractKind: "resolver",
    plan: Effect.fnUntraced(function*(context) {
      const parts = yield* Effect.fromResult(toParts(options.name, { ...context.reader.context, operation }))
      const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName: parts.name } }

      const latest = reader.ens.deployment.v2?.implementations.permissionedResolver
      if (latest === undefined) {
        return yield* new ConfigError.ConfigError({
          reason: new ConfigError.UnsupportedOnDeployment({ feature: "PermissionedResolver upgrades" }),
          ...reader.context
        })
      }
      if (options.implementation !== undefined && !isAddress(options.implementation)) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidAddress({
            input: options.implementation,
            detail: "the implementation is not an address"
          }),
          ...reader.context
        })
      }
      const target = options.implementation === undefined ? latest : getAddress(options.implementation)

      const loaded = yield* load(reader, parts)
      const resolver = yield* requirePermissionedResolver(reader, loaded, "upgrades")
      const word = yield* Effect.tryPromise({
        try: () => getStorageAt(reader.client, { address: resolver, slot: implementationSlot, ...blockOf(reader) }),
        catch: (cause) => fromViem(cause, { ...reader.context, contract: resolver, functionName: "eth_getStorageAt" })
      })
      const current = getAddress(sliceHex(word ?? zeroHash, 12))
      if (isAddressEqual(current, target)) {
        return yield* new InputError.InputError({
          reason: new InputError.InvalidArgument({
            argument: "implementation",
            input: target,
            detail: "the resolver already runs this implementation"
          }),
          ...reader.context,
          contract: resolver
        })
      }

      // The proxy checks only the upgrade role; whether the target accepts the current implementation is checked here.
      const approved = yield* readContractOrUndefined(reader, {
        address: target,
        abi: Abis.v2.permissionedResolver,
        functionName: "canUpgradeFrom",
        args: [current]
      }).pipe(
        // An address without code is no implementation either.
        Effect.catchIf(
          (error) => error._tag === "ConfigError" && error.reason._tag === "ContractNotDeployed",
          () => Effect.undefined
        )
      )
      if (approved !== true) {
        return yield* new InputError.InputError({
          reason: new InputError.UpgradeNotApproved({ implementation: target }),
          ...reader.context,
          contract: resolver
        })
      }

      return makePlan({
        operation,
        chainId: reader.chainId,
        account: context.account,
        steps: [{
          id: "upgrade",
          description: "Upgrade resolver",
          calls: [{
            to: resolver,
            data: encodeFunctionData({
              abi: Abis.v2.permissionedResolver,
              functionName: "upgradeToAndCall",
              args: [target, "0x"]
            }),
            value: BigInt(0)
          }]
        }],
        touches: { names: [parts.name], addresses: [] }
      })
    }),
    value: () => undefined
  })
