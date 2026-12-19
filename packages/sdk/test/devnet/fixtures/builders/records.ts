import { Abis } from "@ensforge/contracts"
import * as Effect from "effect/Effect"
import { type Address, bytesToHex, decodeFunctionResult, encodeFunctionData, type Hex, namehash } from "viem"
import type { PrivateKeyAccount } from "viem/accounts"
import { packetToBytes } from "viem/ens"

import type * as Context from "../Context.ts"

/**
 * Records to write. Addresses are raw bytes per coin type.
 *
 * @internal
 */
export interface Records {
  readonly texts?: { readonly [key: string]: string } | undefined
  readonly addresses?: ReadonlyArray<readonly [coinType: bigint, value: Hex]> | undefined
  readonly contenthash?: Hex | undefined
  readonly abis?: ReadonlyArray<readonly [contentType: bigint, data: Hex]> | undefined
  readonly interfaces?: ReadonlyArray<readonly [interfaceId: Hex, implementer: Address]> | undefined
  /** ENSIP-24 data records, which only the PermissionedResolver takes. */
  readonly data?: { readonly [key: string]: Hex } | undefined
}

/**
 * Writes `records` for `node` on an ENSv1 PublicResolver of any generation with these setters.
 *
 * @internal
 */
export const setV1Records = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly resolver: Address
  readonly node: Hex
  readonly from: PrivateKeyAccount
  readonly records: Records
}) {
  const resolver = { address: options.resolver, abi: Abis.v1.publicResolver }
  const account = { account: options.from }
  const { records, node } = options

  for (const [key, value] of Object.entries(records.texts ?? {})) {
    yield* c.call(resolver, "setText", [node, key, value], account)
  }
  for (const [coinType, value] of records.addresses ?? []) {
    yield* c.call(resolver, "setAddr", [node, coinType, value], account)
  }
  if (records.contenthash !== undefined) {
    yield* c.call(resolver, "setContenthash", [node, records.contenthash], account)
  }
  for (const [contentType, data] of records.abis ?? []) {
    yield* c.call(resolver, "setABI", [node, contentType, data], account)
  }
  for (const [interfaceId, implementer] of records.interfaces ?? []) {
    yield* c.call(resolver, "setInterface", [node, interfaceId, implementer], account)
  }
})

/**
 * Writes `records` for `name` on a PermissionedResolver, whose setters take the DNS-encoded name.
 *
 * @internal
 */
export const setV2Records = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly resolver: Address
  readonly name: string
  readonly from: PrivateKeyAccount
  readonly records: Records
}) {
  const resolver = { address: options.resolver, abi: Abis.v2.permissionedResolver }
  const account = { account: options.from }
  const { records } = options
  const name = bytesToHex(packetToBytes(options.name))

  for (const [key, value] of Object.entries(records.texts ?? {})) {
    yield* c.call(resolver, "setText", [name, key, value], account)
  }
  for (const [coinType, value] of records.addresses ?? []) {
    yield* c.call(resolver, "setAddress", [name, coinType, value], account)
  }
  if (records.contenthash !== undefined) {
    yield* c.call(resolver, "setContenthash", [name, records.contenthash], account)
  }
  for (const [contentType, data] of records.abis ?? []) {
    yield* c.call(resolver, "setABI", [name, contentType, data], account)
  }
  for (const [interfaceId, implementer] of records.interfaces ?? []) {
    yield* c.call(resolver, "setInterface", [name, interfaceId, implementer], account)
  }
  for (const [key, value] of Object.entries(records.data ?? {})) {
    yield* c.call(resolver, "setData", [name, key, value], account)
  }
})

/**
 * A text record read through ENSIP-10 `resolve`, as PermissionedResolvers answer it.
 *
 * @internal
 */
export const resolveText = Effect.fnUntraced(function*(c: Context.Context, options: {
  readonly resolver: Address
  readonly name: string
  readonly key: string
}) {
  const answer = yield* c.read(
    { address: options.resolver, abi: Abis.v2.permissionedResolver },
    "resolve",
    [
      bytesToHex(packetToBytes(options.name)),
      encodeFunctionData({
        abi: Abis.shared.textResolver,
        functionName: "text",
        args: [namehash(options.name), options.key]
      })
    ]
  )

  return decodeFunctionResult({ abi: Abis.shared.textResolver, functionName: "text", data: answer })
})
