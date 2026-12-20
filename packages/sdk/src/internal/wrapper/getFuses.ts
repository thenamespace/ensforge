import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import { type Address, type Hex, hexToBigInt, isAddressEqual } from "viem"

import * as ConfigError from "../../ConfigError.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as Wrapper from "../../Wrapper.ts"
import { nonZero } from "../address.ts"
import { l2LocationOf } from "../name/location.ts"
import { parts as toParts } from "../name/parts.ts"
import { readContract } from "../rpc/readContract.ts"
import * as Reader from "../rpc/reader.ts"
import { decode, knownFuses } from "./fuses.ts"

// The registry's owner of the node and the NameWrapper's `getData`, in one batched round: the NameWrapper holds the
// name only while it is the registry owner, whatever `getData` still records.
const readData = (
  reader: Reader.Reader,
  contracts: { readonly registry: Address; readonly nameWrapper: Address },
  node: Hex
): Effect.Effect<
  { readonly registryOwner: Address | null; readonly data: Wrapper.Data },
  EnsforgeError.EnsforgeError
> =>
  Effect.map(
    Effect.all([
      readContract(reader, {
        address: contracts.registry,
        abi: Abis.v1.ensRegistry,
        functionName: "owner",
        args: [node],
        contractKind: "registry"
      }),
      readContract(reader, {
        address: contracts.nameWrapper,
        abi: Abis.v1.nameWrapper,
        functionName: "getData",
        args: [hexToBigInt(node)],
        contractKind: "wrapper"
      })
    ], { concurrency: "unbounded" }),
    ([registryOwner, [owner, fuses, expiry]]) => ({
      registryOwner: nonZero(registryOwner),
      data: {
        owner: nonZero(owner),
        fuses,
        burned: decode(fuses),
        // `>>> 0` reads the mask back as uint32: JavaScript's bitwise operators sign bit 31, an unnamed parent fuse.
        unknownFuses: (fuses & ~knownFuses) >>> 0,
        expiry: expiry === BigInt(0) ? null : expiry,
        chainId: reader.chainId
      }
    })
  )

/** @internal */
export const getFuses = Effect.fn("Wrapper.getFuses")(function*(
  ens: Ensforge.Ensforge,
  options: Wrapper.getFuses.Parameters
): Effect.fn.Return<Wrapper.Data | null, EnsforgeError.EnsforgeError> {
  const context = { operation: "Wrapper.getFuses", ensName: options.name }
  const reader = yield* Effect.fromResult(Reader.make(ens, options, context))
  const parts = yield* Effect.fromResult(toParts(options.name, context))
  const v1 = ens.deployment.v1?.contracts
  if (v1 === undefined) {
    return yield* new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "The NameWrapper" }),
      ...reader.context
    })
  }

  const { registryOwner, data } = yield* readData(reader, v1, parts.node)
  if (registryOwner !== null) return isAddressEqual(registryOwner, v1.nameWrapper) ? data : null

  // A name ENS's registry does not hold may be a Linea name, which Linea Names' NameWrapper holds on Linea.
  const location = yield* l2LocationOf(reader, parts)
  const linea = ens.deployment.namespaces?.linea
  if (location?.id !== "linea" || linea === undefined) return null

  const l2 = yield* Effect.fromResult(Reader.on(reader, location.chainId))
  const onLinea = yield* readData(l2, linea.contracts, parts.node)

  return onLinea.registryOwner !== null && isAddressEqual(onLinea.registryOwner, linea.contracts.nameWrapper)
    ? onLinea.data
    : null
})
