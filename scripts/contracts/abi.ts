import * as Arr from "effect/Array"
import * as Order from "effect/Order"
import * as Result from "effect/Result"

/** A parameter of an ABI item, as solc writes it. */
export interface AbiParameter {
  readonly type: string
  readonly name?: string
  readonly internalType?: string
  readonly indexed?: boolean
  readonly components?: ReadonlyArray<AbiParameter>
}

/** One item of a JSON ABI: a function, event, error, constructor, fallback or receive. */
export interface AbiItem {
  readonly type: string
  readonly name?: string
  readonly inputs?: ReadonlyArray<AbiParameter>
  readonly outputs?: ReadonlyArray<AbiParameter>
  readonly stateMutability?: string
  readonly anonymous?: boolean
}

/** A JSON ABI. */
export type Abi = ReadonlyArray<AbiItem>

const canonicalType = (parameter: AbiParameter): string => {
  if (!parameter.type.startsWith("tuple")) return parameter.type
  const components = Arr.join(Arr.map(parameter.components ?? [], canonicalType), ",")
  return `(${components})${parameter.type.slice("tuple".length)}`
}

/**
 * The canonical signature of an item, unique within an ABI: `function name(uint256,(address,bytes))`. Constructors,
 * fallbacks and receives have one per contract, so their signature is their type.
 */
export const signature = (item: AbiItem): string => {
  if (item.type === "constructor" || item.type === "fallback" || item.type === "receive") return item.type
  return `${item.type} ${item.name ?? ""}(${Arr.join(Arr.map(item.inputs ?? [], canonicalType), ",")})`
}

const typeRank = ["constructor", "error", "event", "fallback", "function", "receive"]

/** Items by type, then name, then signature, so generated files do not change with record order. */
export const itemOrder: Order.Order<AbiItem> = Order.combine(
  Order.mapInput(Order.Number, (item: AbiItem) => typeRank.indexOf(item.type)),
  Order.combine(
    Order.mapInput(Order.String, (item: AbiItem) => item.name ?? ""),
    Order.mapInput(Order.String, signature)
  )
)

/**
 * The superset of `abis`: every item of every ABI, once per signature, in {@link itemOrder}. The first ABI wins when
 * two hold the same signature, so list the newest record first.
 */
export const merge = (abis: ReadonlyArray<Abi>): Abi => {
  const items = new Map<string, AbiItem>()
  for (const abi of abis) {
    for (const item of abi) {
      const key = signature(item)
      if (!items.has(key)) items.set(key, item)
    }
  }
  return Arr.sort(items.values(), itemOrder)
}

/** The items of `abi` named in `names`, or the names it lacks. */
export const pick = (abi: Abi, names: ReadonlyArray<string>): Result.Result<Abi, ReadonlyArray<string>> => {
  const missing = Arr.filter(names, (name) => !Arr.some(abi, (item) => item.name === name))
  if (missing.length > 0) return Result.fail(missing)
  return Result.succeed(Arr.filter(abi, (item) => item.name !== undefined && names.includes(item.name)))
}

/** The items of `abis` of one `type` (`error`, `event`), merged and ordered. */
export const itemsOfType = (abis: ReadonlyArray<Abi>, type: string): Abi =>
  merge(Arr.map(abis, (abi) => Arr.filter(abi, (item) => item.type === type)))
