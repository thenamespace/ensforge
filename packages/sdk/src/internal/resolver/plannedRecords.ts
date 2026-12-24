import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Option from "effect/Option"
import { type Address, type Hex, isAddressEqual } from "viem"

import type { Parts } from "../name/parts.ts"
import { decodeCall } from "../plan/decodeCall.ts"
import { earlierCalls } from "../plan/earlier.ts"
import type { Reader } from "../rpc/reader.ts"

/**
 * The setters that change a name's addresses, a clear or a link of every record among them.
 *
 * @internal
 */
export const addressSetters: ReadonlySet<string> = new Set([
  "clearRecords",
  "linkToNode",
  "linkToRecord",
  "setAddr",
  "setAddress"
])

const recordSetters: ReadonlySet<string> = new Set([
  ...addressSetters,
  "setABI",
  "setContenthash",
  "setDNSRecords",
  "setData",
  "setInterface",
  "setName",
  "setPubkey",
  "setText",
  "setZonehash"
])

// The names whose records a resolver call writes, as the resolver keys them: a node, or a DNS-encoded name.
const writtenKeys = (data: Hex, setters: ReadonlySet<string>): ReadonlyArray<string> => {
  const decoded = Option.orElse(
    decodeCall(Abis.v2.permissionedResolver, data),
    () => decodeCall(Abis.v1.publicResolver, data)
  )
  if (Option.isNone(decoded)) return []

  const { args, functionName } = decoded.value
  if (functionName === "multicall") return Arr.flatMap(args[0], (inner) => writtenKeys(inner, setters))
  if (functionName === "multicallWithNodeCheck") return Arr.flatMap(args[1], (inner) => writtenKeys(inner, setters))

  return setters.has(functionName) ? [String(args?.[0])] : []
}

const plannedKeys = (
  reader: Reader,
  resolver: Address,
  setters: ReadonlySet<string> = recordSetters
): ReadonlyArray<string> =>
  Arr.flatMap(
    earlierCalls(reader),
    (call) => isAddressEqual(call.to, resolver) ? writtenKeys(call.data, setters) : []
  )

const isOf = ({ dns, node }: Parts, key: string): boolean => key === node || key === dns

/**
 * Whether an earlier plan of the send writes records of the name on `resolver`, through one of `setters` when given:
 * what is read there now is out of date once this write lands.
 *
 * @internal
 */
export const writesRecords = (
  reader: Reader,
  resolver: Address,
  parts: Parts,
  setters?: ReadonlySet<string>
): boolean => Arr.some(plannedKeys(reader, resolver, setters), (key) => isOf(parts, key))

/**
 * Whether an earlier plan of the send makes `resolver` serve another name than `parts`: it writes that name's records
 * there, or points it there.
 *
 * @internal
 */
export const sharesResolver = (reader: Reader, resolver: Address, parts: Parts): boolean =>
  Arr.some(plannedKeys(reader, resolver), (key) => !isOf(parts, key))
  || Arr.some(reader.earlier, (plan) =>
    Arr.some(plan.touches?.names ?? [], (name) => name !== parts.name)
    // Every call that points a name at a resolver carries its address.
    && Arr.some(plan.calls, (call) => call.data.toLowerCase().includes(resolver.slice(2).toLowerCase())))
