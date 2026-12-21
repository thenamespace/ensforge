import * as Abis from "@ensforge/contracts/Abis"
import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { type Address, bytesToHex, decodeFunctionResult, encodeFunctionData, type Hex, isHex } from "viem"
import { packetToBytes } from "viem/ens"

import * as ConfigError from "../../ConfigError.ts"
import type * as Dns from "../../Dns.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import * as GatewayError from "../../GatewayError.ts"
import { redactUrl } from "../errors/redact.ts"
import { readContract } from "../rpc/readContract.ts"
import type { Reader } from "../rpc/reader.ts"
import { universalResolverOf } from "../rpc/universalResolver.ts"
import { parseSignedSet, RecordType, txtStrings } from "./wire.ts"

/**
 * A DNSSEC proof of a name's TXT records, and those records, each as its character-strings.
 *
 * @internal
 */
export interface Proven {
  readonly proof: Dns.Proof
  readonly records: ReadonlyArray<ReadonlyArray<string>>
}

/**
 * The DNSSEC gateways a read asks: the caller's, or those the deployment's DNSSEC gateway provider lists. Without
 * either it fails with `UnsupportedOnDeployment` before any request.
 *
 * @internal
 */
export const gatewayUrlsOf = (
  reader: Reader,
  override: ReadonlyArray<string> | undefined
): Effect.Effect<ReadonlyArray<string>, EnsforgeError.EnsforgeError> => {
  if (override !== undefined && override.length > 0) return Effect.succeed(override)

  const unsupported = Effect.fail(
    new ConfigError.ConfigError({
      reason: new ConfigError.UnsupportedOnDeployment({ feature: "A DNSSEC gateway", detail: "pass `gatewayUrls`" }),
      ...reader.context
    })
  )
  const provider = reader.ens.deployment.v2?.dns?.gatewayProvider
  if (provider === undefined) return unsupported

  return Effect.flatMap(
    readContract(reader, { address: provider, abi: Abis.v2.dnssecGatewayProvider, functionName: "gateways" }),
    (urls) => urls.length === 0 ? unsupported : Effect.succeed(urls)
  )
}

const Answer = Schema.fromJsonString(
  Schema.Struct({ data: Schema.String.pipe(Schema.refine((s): s is Hex => isHex(s), { expected: "hex data" })) })
)

// Reads the TXT records of `name` from the last RRSet, the one the proof is for. Gateways answer a missing record
// with an empty one.
const toProven = (
  name: string,
  rrsets: ReadonlyArray<Dns.SignedRRSet>
): Result.Result<Proven, GatewayError.GatewayResponseInvalid> => {
  const last = rrsets.at(-1)
  if (last === undefined || last.rrset === "0x") {
    return Result.succeed({ proof: { name, rrsets, inception: 0, expiration: 0, txt: [] }, records: [] })
  }

  return Result.gen(function*() {
    const signed = yield* parseSignedSet(last.rrset)
    const records = signed.typeCovered === RecordType.txt
      ? yield* Result.all(
        Arr.map(
          Arr.filter(signed.records, (record) => record.type === RecordType.txt && record.name === name),
          (record) => txtStrings(record.data)
        )
      )
      : []

    return {
      proof: {
        name,
        rrsets,
        inception: signed.inception,
        expiration: signed.expiration,
        txt: Arr.map(records, (strings) => Arr.join(strings, ""))
      },
      records
    }
  })
}

// One gateway's answer (ENSIP-17 `IDNSGateway.resolve`), as EIP-3668 clients ask: `GET` for a URL with `{data}`, a
// JSON `POST` of `{ data, sender }` otherwise.
const ask = (
  url: string,
  name: string,
  data: Hex,
  sender: Address,
  context: EnsforgeError.Context
): Effect.Effect<Proven, GatewayError.GatewayError> => {
  const redacted = redactUrl(url)
  const invalid = (cause: unknown) =>
    new GatewayError.GatewayError({
      reason: new GatewayError.GatewayResponseInvalid({ url: redacted, cause }),
      ...context
    })

  const failed = (fields: { readonly status?: number; readonly cause?: unknown }) =>
    new GatewayError.GatewayError({
      reason: new GatewayError.GatewayRequestFailed({ url: redacted, ...fields }),
      ...context
    })

  return Effect.tryPromise({
    // The signal fires when the read is interrupted, and cancels the request and its body, so the body is read here.
    try: (signal) =>
      (url.includes("{data}")
        ? fetch(url.replace("{sender}", sender.toLowerCase()).replace("{data}", data), { signal })
        : fetch(url, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ data, sender }),
          signal
        })).then((response) =>
          response.ok ? response.text().then((text) => ({ response, text })) : { response, text: "" }
        ),
    catch: (cause) => failed({ cause })
  }).pipe(
    Effect.flatMap(({ response, text }) =>
      response.ok ? Effect.succeed(text) : Effect.fail(failed({ status: response.status }))
    ),
    Effect.flatMap((text) => Effect.mapError(Schema.decodeUnknownEffect(Answer)(text), invalid)),
    Effect.flatMap((answer) =>
      Effect.try({
        try: () => decodeFunctionResult({ abi: Abis.shared.dnssecGateway, functionName: "resolve", data: answer.data }),
        catch: invalid
      })
    ),
    Effect.flatMap((rrsets) => Effect.mapError(Effect.fromResult(toProven(name, rrsets)), invalid))
  )
}

/**
 * Fetches the DNSSEC proof of the TXT records of `name`, a normalized DNS name, from the first gateway that answers.
 * It is not verified. Fails with the last gateway's error when none answers.
 *
 * @internal
 */
export const fetchTxtProof = (
  reader: Reader,
  name: string,
  urls: ReadonlyArray<string>
): Effect.Effect<Proven, GatewayError.GatewayError> => {
  const data = encodeFunctionData({
    abi: Abis.shared.dnssecGateway,
    functionName: "resolve",
    args: [bytesToHex(packetToBytes(name)), RecordType.txt]
  })
  // DNSSEC gateways answer every sender alike. The Universal Resolver relays the lookups of DNS name resolution, so
  // naming it sends the request resolution sends.
  const sender = universalResolverOf(reader)

  return Effect.firstSuccessOf(Arr.map(urls, (url) => ask(url, name, data, sender, reader.context)))
}
