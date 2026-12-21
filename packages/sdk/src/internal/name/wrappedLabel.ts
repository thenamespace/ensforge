import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import { labelhash, size, stringToBytes } from "viem"

import type * as EnsforgeError from "../../EnsforgeError.ts"
import type * as InputError from "../../InputError.ts"
import { readContractOrUndefined } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { dnsDecode } from "./dns.ts"
import { encodedLabel, invalidName } from "./normalize.ts"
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

/**
 * Fails unless the NameWrapper can take `labels` as text: it stores names in DNS wire format, whose labels hold at
 * most 255 bytes (`LabelTooLong`), and hashes each label as written, so a label known only by its hash (`[af2c…]`)
 * would wrap another name.
 *
 * @internal
 */
export const requireWrappableLabels = (
  name: string,
  labels: ReadonlyArray<string>,
  context: EnsforgeError.Context
): Result.Result<void, InputError.InputError> =>
  Option.match(Arr.findFirst(labels, (label) => encodedLabel.test(label) || size(stringToBytes(label)) > 255), {
    onNone: () => Result.void,
    onSome: (label) =>
      Result.fail(invalidName(name, {
        detail: encodedLabel.test(label)
          ? `the NameWrapper stores the name's labels, so it needs ${label} as text, not its hash`
          : "the NameWrapper takes labels of at most 255 bytes"
      }, context))
  })
