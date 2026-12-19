import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { hexToBigInt, isHex } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as InputError from "../../InputError.ts"
import type * as Name from "../../Name.ts"
import { readContract } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { findResolver } from "../rpc/universalResolver.ts"
import { l2Reader, servedLocation } from "./location.ts"
import { parts as toParts } from "./parts.ts"
import { readName } from "./read.ts"
import { inheritedResolver } from "./served.ts"
import { classify, toRegistryState, toServedState } from "./state.ts"

/** @internal */
export const get = Effect.fn("Name.get")(function*(
  ens: Ensforge.Ensforge,
  options: Name.get.Parameters
): Effect.fn.Return<Name.State, EnsforgeError.EnsforgeError> {
  const context = { operation: "Name.get", ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))

  // `findResolver` shares the first batched round with the registry reads. Only names without a resolver of their
  // own need it, so only they fail when it does.
  const { data, found } = yield* Effect.all({
    data: readName(reader, parts),
    found: Effect.result(findResolver(reader, parts))
  }, { concurrency: "unbounded" })
  const kind = classify(data, ens.deployment)
  const state = toRegistryState(data, kind, ens.deployment)
  const inEns = { chainId: reader.chainId, location: null }
  if (state.resolver !== null) return { ...state, ...inEns, inheritedResolver: null }

  const served = yield* inheritedResolver(reader, parts, yield* Effect.fromResult(found))
  if (served === null) return { ...state, ...inEns, inheritedResolver: null }
  if (kind !== "available" || !served.inherited) return { ...state, ...inEns, inheritedResolver: served.address }

  const { kind: servedKind, location } = yield* servedLocation(reader, parts, served)
  if (location?.kind !== "l2") {
    return {
      ...(servedKind === null || servedKind === "l2" ? state : toServedState(state, servedKind)),
      chainId: reader.chainId,
      location,
      inheritedResolver: served.address
    }
  }

  // An L2 name is read on its L2. One the client cannot reach keeps only its location.
  const external = {
    ...toServedState(state, "l2"),
    protocol: "l2",
    chainId: location.chainId,
    location,
    inheritedResolver: served.address
  } as const
  const l2 = yield* Effect.fromResult(l2Reader(reader, location, false))
  if (l2 === null) return external

  const { readL2State } = yield* Effect.promise(() => import("../namespace/l2State.ts"))
  const { fuses: _fuses, ...l2State } = yield* readL2State(l2, location, parts)

  return { ...external, ...l2State }
})

/** @internal */
export const getLocation = Effect.fn("Name.getLocation")(function*(
  ens: Ensforge.Ensforge,
  options: Name.getLocation.Parameters
): Effect.fn.Return<Name.Location | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Name.getLocation", ensName: options.name }
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))

  const served = yield* inheritedResolver(reader, parts, yield* findResolver(reader, parts))
  if (served === null || !served.inherited) return null

  const { location } = yield* servedLocation(reader, parts, served)

  return location
})

/** @internal */
export const getLabel = Effect.fn("Name.getLabel")(function*(
  ens: Ensforge.Ensforge,
  options: Name.getLabel.Parameters
): Effect.fn.Return<string | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Name.getLabel" }
  if (!isHex(options.labelhash) || options.labelhash.length !== 66) {
    return yield* new InputError.InputError({
      reason: new InputError.InvalidArgument({
        argument: "labelhash",
        input: options.labelhash,
        detail: "a labelhash is 32 bytes of hex"
      }),
      ...context
    })
  }

  const labelStore = ens.deployment.v2?.contracts.labelStore
  if (labelStore === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "LabelStore" }),
      ...context,
      chainId: ens.chain.id
    })
  }

  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const label = yield* readContract(reader, {
    address: labelStore,
    abi: Abis.v2.labelStore,
    functionName: "getLabel",
    args: [hexToBigInt(options.labelhash)]
  })

  return label === "" ? null : label
})
