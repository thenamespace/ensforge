import * as Abis from "@ensforge/contracts/Abis"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import { labelhash } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { dnsDecode } from "./dns.ts"
import { encodedLabel } from "./normalize.ts"
import type { Parts } from "./parts.ts"

/**
 * The text of a name's first label, which the NameWrapper's label-keyed calls hash (M15): the label itself, or for a
 * label known only by its hash, the one the NameWrapper recorded when the name was last wrapped
 * (`NameWrapper.names`). `undefined` when nobody knows it: a NameWrapper call keyed by the literal `[hash]` would
 * create another name.
 *
 * @internal
 */
export const wrappedLabel = Effect.fnUntraced(function*(
  reader: Reader,
  parts: Parts
): Effect.fn.Return<string | undefined, EnsforgeError.EnsforgeError> {
  if (!parts.encodedLabel) return parts.label

  const nameWrapper = reader.ens.deployment.v1?.contracts.nameWrapper
  if (nameWrapper === undefined) return undefined

  const dns = yield* readContractOrUndefined(reader, {
    address: nameWrapper,
    abi: Abis.v1.nameWrapper,
    functionName: "names",
    args: [parts.node],
    contractKind: "wrapper"
  })
  if (dns === undefined || dns === "0x") return undefined

  const decoded = dnsDecode(dns)
  if (Result.isFailure(decoded)) return undefined

  const label = decoded.success.split(".")[0] ?? ""

  return !encodedLabel.test(label) && labelhash(label) === parts.labelhash ? label : undefined
})
