import * as Abis from "@ensforge/contracts/Abis"
import * as Roles from "@ensforge/contracts/Roles"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, isAddressEqual, zeroAddress } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import type * as Registry from "../../Registry.ts"
import type * as Write from "../../Write.ts"
import { nonZero, requireAddress } from "../address.ts"
import { load, type Loaded } from "../name/load.ts"
import { parts as toParts } from "../name/parts.ts"
import { requireRegistered } from "../name/write.ts"
import { make as makePlan } from "../plan/plan.ts"
import { subregistryUnchanged } from "../plan/precondition.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { make as makeWrite, type PlanContext } from "../write/write.ts"
import { attachCalls, parentLabel, requireNoSubregistry } from "./deploy.ts"
import { inspect } from "./inspect.ts"
import { plannedRenderer } from "./planned.ts"
import { requireRegistryRoles } from "./roles.ts"
import { requireRegistry } from "./target.ts"

/**
 * Where a registered ENSv2 name's subregistry is set: the registry holding the name and its token. Fails unless the
 * name is registered on ENSv2 and, when the sender is known, it may set the subregistry.
 *
 * @internal
 */
export const requireAttachable = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded,
  sender: Address | undefined
): Effect.fn.Return<{ readonly parentRegistry: Address; readonly tokenId: bigint }, EnsforgeError.EnsforgeError> {
  yield* requireRegistered(reader, loaded)

  const { state } = loaded
  if (state.protocol !== "v2" || state.registry === null || state.tokenId === null) {
    return yield* new NameError.NameError({
      reason: new NameError.UnsupportedProtocol({
        operation: "subregistries",
        detail: "only ENSv2 names have subregistries"
      }),
      ...reader.context
    })
  }
  if (sender !== undefined) {
    yield* requireRegistryRoles(reader, {
      registry: state.registry,
      tokenId: state.tokenId,
      roles: Roles.registry.setSubregistry,
      account: sender
    })
  }

  return { parentRegistry: state.registry, tokenId: state.tokenId }
})

const call = (to: Address, data: Plan.Call["data"]): Plan.Call => ({ to, data, value: BigInt(0) })

// The operation's reader, and the account the plan's calls run as when one is known.
const setup = Effect.fnUntraced(function*(context: PlanContext, operation: string, ensName?: string) {
  const reader = { ...context.reader, context: { ...context.reader.context, operation, ensName } }
  const sender = (yield* context.sender) ?? context.account

  return { reader, sender }
})

/** @internal */
export const attach = (options: Registry.attach.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "Registry.attach",
    contractKind: "registry",
    plan: Effect.fnUntraced(function*(context) {
      const parts = yield* Effect.fromResult(
        toParts(options.name, { ...context.reader.context, operation: "Registry.attach" })
      )
      const { reader, sender } = yield* setup(context, "Registry.attach", parts.name)
      const registry = options.registry === null
        ? zeroAddress
        : yield* Effect.fromResult(requireAddress(options.registry, "registry", reader.context))

      const loaded = yield* load(reader, parts)
      const holder = yield* requireAttachable(reader, loaded, sender)
      const warnings: Array<Plan.Warning> = []
      let label: string | undefined
      if (options.registry !== null) {
        yield* Effect.fromResult(
          requireNoSubregistry({
            name: parts.name,
            current: loaded.state.subregistry,
            registry,
            replace: options.replace
          }, reader.context)
        )

        // An address the caller pastes in must be a registry that can sit under a name (L15).
        const info = yield* inspect(reader, registry, undefined)
        if (info.kind === "unknown" || info.kind === "root" || info.kind === "eth") {
          return yield* new InputError.InputError({
            reason: new InputError.InvalidAddress({
              input: registry,
              detail: info.kind === "unknown"
                ? "it is not an ENSv2 registry"
                : `it is the ${info.kind === "root" ? "root" : ".eth"} registry, which never sits under a name`
            }),
            ...reader.context,
            contract: registry
          })
        }
        if (info.upgrade.blocker === null || info.upgrade.blocker === "unauthorized") {
          warnings.push({
            code: "REGISTRY_UPGRADE_AVAILABLE",
            message: `${registry} runs an older registry implementation; \`Registry.upgrade\` moves it to the latest.`
          })
        }

        if (options.setParent !== false) {
          const parent = yield* parentLabel(reader, parts)
          label = parent.label
          warnings.push(...parent.warnings)
          if (label !== undefined && sender !== undefined) {
            yield* requireRegistryRoles(reader, {
              registry,
              tokenId: null,
              roles: Roles.registry.setParent,
              account: sender
            })
          }
        }
      }
      // The precondition needs the label as `getSubregistry` takes it, which a `[labelhash]` name may not have.
      const known = label ?? (parts.encodedLabel ? undefined : parts.label)

      return makePlan({
        operation: "Registry.attach",
        chainId: reader.chainId,
        account: context.account,
        steps: [{
          id: "attach",
          description: options.registry === null ? "Detach registry" : "Attach registry",
          calls: attachCalls({ ...holder, registry, label }),
          ...(known === undefined
            ? {}
            : { preconditions: [subregistryUnchanged(holder.parentRegistry, known, loaded.state.subregistry)] })
        }],
        warnings,
        touches: { names: [parts.name], addresses: [] }
      })
    }),
    value: () => undefined
  })

/** @internal */
export const setUri = (options: Registry.setUri.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "Registry.setUri",
    contractKind: "registry",
    plan: Effect.fnUntraced(function*(context) {
      const { reader, sender } = yield* setup(context, "Registry.setUri", options.name)
      const registry = yield* requireRegistry(reader, options)
      const contract = { address: registry, abi: Abis.v2.userRegistry } as const

      // The current renderer stays unless another is given.
      const renderer = options.renderer === undefined
        ? plannedRenderer(reader, registry)
          ?? nonZero((yield* readContractOrUndefined(reader, { ...contract, functionName: "getURI" }))?.[1])
          ?? zeroAddress
        : options.renderer === null
        ? zeroAddress
        : yield* Effect.fromResult(requireAddress(options.renderer, "renderer", reader.context))
      if (sender !== undefined) {
        yield* requireRegistryRoles(reader, { registry, tokenId: null, roles: Roles.registry.setUri, account: sender })
      }

      return makePlan({
        operation: "Registry.setUri",
        chainId: reader.chainId,
        account: context.account,
        steps: [{
          id: "uri",
          description: "Set registry URI",
          calls: [
            call(registry, encodeFunctionData({ ...contract, functionName: "setURI", args: [options.uri, renderer] }))
          ]
        }],
        touches: { names: [], addresses: [registry] }
      })
    }),
    value: () => undefined
  })

/** @internal */
export const upgrade = (options: Registry.upgrade.Options): Write.Write<void, EnsforgeError.EnsforgeError> =>
  makeWrite({
    options,
    operation: "Registry.upgrade",
    contractKind: "registry",
    plan: Effect.fnUntraced(function*(context) {
      const { reader, sender } = yield* setup(context, "Registry.upgrade", options.name)
      const registry = yield* requireRegistry(reader, options)
      const contract = { address: registry, abi: Abis.v2.userRegistry } as const
      const fail = (reason: InputError.Reason) =>
        new InputError.InputError({ reason, ...reader.context, contract: registry })

      const info = yield* inspect(reader, registry, undefined)
      const current = info.implementation
      const target = options.implementation === undefined
        ? info.upgrade.latest
        : yield* Effect.fromResult(requireAddress(options.implementation, "implementation", reader.context))
      if (current === null || target === null) {
        return yield* fail(
          new InputError.UpgradeNotApproved({
            detail: current === null
              ? "the registry is not an upgradeable proxy"
              : "ensforge knows no upgrade target for this registry; pass `implementation`"
          })
        )
      }
      if (isAddressEqual(current, target)) {
        return yield* fail(
          new InputError.InvalidArgument({
            argument: "implementation",
            input: target,
            detail: "the registry already runs this implementation"
          })
        )
      }

      // The proxy takes only a target that accepts the current implementation; an emancipated registry also only one
      // its upgrade set lists. Implementations before contracts-v2 #505 are accepted by none (KL-23).
      const upgradeSet = info.emancipated
        ? nonZero(yield* readContractOrUndefined(reader, { ...contract, functionName: "UPGRADE_SET" }))
        : null
      const { accepts, listed } = yield* Effect.all({
        accepts: readContractOrUndefined(reader, {
          address: target,
          abi: Abis.v2.userRegistry,
          functionName: "canUpgradeFrom",
          args: [current]
        }).pipe(
          Effect.catchIf(
            (error) => error._tag === "ConfigError" && error.reason._tag === "ContractNotDeployed",
            () => Effect.undefined
          )
        ),
        listed: upgradeSet === null ? Effect.succeed(true) : readContractOrUndefined(reader, {
          address: upgradeSet,
          abi: Abis.v2.permissionedAddressSet,
          functionName: "includes",
          args: [target]
        })
      }, { concurrency: "unbounded" })
      if (accepts !== true || listed !== true) {
        return yield* fail(
          new InputError.UpgradeNotApproved({
            implementation: target,
            detail: accepts !== true
              ? `it does not accept an upgrade from ${current}`
              : "the emancipated registry's upgrade set does not list it"
          })
        )
      }
      if (sender !== undefined) {
        yield* requireRegistryRoles(reader, { registry, tokenId: null, roles: Roles.registry.upgrade, account: sender })
      }

      return makePlan({
        operation: "Registry.upgrade",
        chainId: reader.chainId,
        account: context.account,
        steps: [{
          id: "upgrade",
          description: "Upgrade registry",
          // No call after the upgrade: contracts-v2 #506 refuses one that nests another upgrade.
          calls: [
            call(registry, encodeFunctionData({ ...contract, functionName: "upgradeToAndCall", args: [target, "0x"] }))
          ]
        }],
        touches: { names: [], addresses: [registry] }
      })
    }),
    value: () => undefined
  })
