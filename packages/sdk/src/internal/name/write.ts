import * as Abis from "@ensforge/contracts/Abis"
import * as Deployments from "@ensforge/contracts/Deployments"
import * as Effect from "effect/Effect"
import { type Address, encodeFunctionData, getAddress, isAddress } from "viem"
import { getCode } from "viem/actions"

import * as ConfigError from "../../ConfigError.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import * as NameError from "../../NameError.ts"
import type * as Plan from "../../Plan.ts"
import * as ResolverError from "../../ResolverError.ts"
import { fromViem } from "../errors/fromViem.ts"
import { blockOf, type Reader } from "../rpc/reader.ts"
import { findResolver } from "../rpc/universalResolver.ts"
import type { Loaded } from "./load.ts"
import { servedLocation } from "./location.ts"
import { inheritedResolver } from "./served.ts"

const nameError = (reader: Reader, reason: NameError.Reason) => new NameError.NameError({ reason, ...reader.context })

/**
 * Fails unless ENS's registries hold the name, registered and reachable. A name no registry holds is `NameExternal`
 * when an L2 namespace or an off-chain provider serves it, else `NameNotRegistered`.
 *
 * @internal
 */
export const requireRegistered = Effect.fnUntraced(function*(
  reader: Reader,
  loaded: Loaded
): Effect.fn.Return<void, EnsforgeError.EnsforgeError> {
  const { state, data: { parts } } = loaded
  switch (state.status) {
    case "registered":
      if (!state.reachable) return yield* nameError(reader, new NameError.NameUnreachable({}))
      return
    case "grace":
    case "expired":
      return yield* nameError(reader, new NameError.NameExpired(state.expiry === null ? {} : { expiry: state.expiry }))
    case "reserved":
      return yield* nameError(reader, new NameError.NameReserved({}))
    case "external":
      return yield* nameError(reader, new NameError.NameExternal({}))
    case "available":
      break
  }

  const served = yield* inheritedResolver(reader, parts, yield* findResolver(reader, parts))
  const { kind, location } = served === null || !served.inherited
    ? { kind: null, location: null }
    : yield* servedLocation(reader, parts, served)
  if (kind === null) return yield* nameError(reader, new NameError.NameNotRegistered({}))

  const provider = location?.kind === "offchain" && served !== null
    ? location.provider ?? Deployments.offchainProvider({ chainId: reader.chainId, resolver: served.address })
    : undefined

  return yield* nameError(
    reader,
    new NameError.NameExternal({
      ...(location?.kind === "l2" ? { chainId: location.chainId } : {}),
      ...(provider === undefined ? {} : { provider: provider.name })
    })
  )
})

/**
 * The call that points a registered name at `resolver`: its ENSv2 registry's `setResolver` on its token, or the ENSv1
 * registry's (the NameWrapper's, for a wrapped name).
 *
 * @internal
 */
export const setResolverCall = (
  reader: Reader,
  { state, data }: Loaded,
  resolver: Address
): Effect.Effect<Plan.Call, ConfigError.ConfigError> => {
  if (state.protocol === "v2" && state.registry !== null && state.tokenId !== null) {
    return Effect.succeed({
      to: state.registry,
      data: encodeFunctionData({
        abi: Abis.v2.permissionedRegistry,
        functionName: "setResolver",
        args: [state.tokenId, resolver]
      }),
      value: BigInt(0)
    })
  }

  const contracts = reader.ens.deployment.v1?.contracts
  if (state.protocol === "v2" || contracts === undefined) {
    return Effect.fail(
      new ConfigError.ConfigError({
        reason: new ConfigError.UnsupportedOnDeployment({ feature: "Setting the resolver of this name" }),
        ...reader.context
      })
    )
  }

  // The NameWrapper's `setResolver(bytes32,address)` has the registry's signature.
  return Effect.succeed({
    to: state.wrapped ? contracts.nameWrapper : contracts.registry,
    data: encodeFunctionData({
      abi: Abis.v1.ensRegistry,
      functionName: "setResolver",
      args: [data.parts.node, resolver]
    }),
    value: BigInt(0)
  })
}

/**
 * The resolver a `resolver` option names. `"default"` is ENSv1's public resolver, for ENSv1 names: ENSv2's
 * PublicResolverV2 authorizes only names the NameWrapper knows, so ENSv2 names name a resolver of their own. A call to
 * an address without code succeeds and does nothing, so the address must have code unless `allowNonContract`.
 *
 * @internal
 */
export const requestedResolver = Effect.fnUntraced(function*(
  reader: Reader,
  { state }: Loaded,
  resolver: string,
  options: { readonly allowNonContract?: boolean | undefined } = {}
): Effect.fn.Return<Address, EnsforgeError.EnsforgeError> {
  if (resolver === "default") {
    if (state.protocol === "v2") {
      return yield* nameError(
        reader,
        new NameError.UnsupportedProtocol({
          operation: "resolver: \"default\"",
          detail: "the default resolver is ENSv1's public resolver; pass the address of a resolver for the ENSv2 name"
        })
      )
    }

    const publicResolver = reader.ens.deployment.v1?.contracts.publicResolver
    if (publicResolver !== undefined) return publicResolver

    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "The default resolver" }),
      ...reader.context
    })
  }

  if (!isAddress(resolver)) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidAddress({ input: resolver, detail: "the resolver is not an address" }),
      ...reader.context
    })
  }

  const address = getAddress(resolver)
  if (options.allowNonContract === true) return address

  const code = yield* Effect.tryPromise({
    try: () => getCode(reader.client, { address, ...blockOf(reader) }),
    catch: (cause) => fromViem(cause, { ...reader.context, contract: address, functionName: "eth_getCode" })
  })
  if (code !== undefined && code !== "0x") return address

  return yield* new ResolverError.ResolverError({
    reason: new ResolverError.ResolverNotDeployed({ resolver: address }),
    ...reader.context
  })
})
