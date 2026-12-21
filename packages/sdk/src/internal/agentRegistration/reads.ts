import * as Arr from "effect/Array"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Str from "effect/String"

import type * as AgentRegistration from "../../AgentRegistration.ts"
import type * as Ensforge from "../../Ensforge.ts"
import type * as EnsforgeError from "../../EnsforgeError.ts"
import { getRecords } from "../indexer/reads.ts"
import * as Records from "../records/get.ts"
import { fromKey, toKey } from "./key.ts"

const textPrefix = "text:"

/** @internal */
export const verify = Effect.fn("AgentRegistration.verify")(function*(
  ens: Ensforge.Ensforge,
  options: AgentRegistration.verify.Parameters
): Effect.fn.Return<boolean, EnsforgeError.EnsforgeError> {
  const { registry, agentId, ...read } = options
  const key = yield* Effect.fromResult(
    toKey({ registry, agentId }, { operation: "AgentRegistration.verify", ensName: options.name })
  )
  const { texts } = yield* Records.get(ens, { ...read, texts: [key] })

  // ENSIP-25: any non-empty value attests the registration; its content means nothing.
  return (texts?.[key] ?? "") !== ""
})

/** @internal */
export const get = Effect.fn("AgentRegistration.get")(function*(
  ens: Ensforge.Ensforge,
  options: AgentRegistration.get.Parameters
): Effect.fn.Return<ReadonlyArray<AgentRegistration.AgentRegistration>, EnsforgeError.EnsforgeError> {
  // A resolver cannot list its text keys: the indexer's inventory names them, and the chain says which are set.
  const indexed = yield* getRecords(ens, { name: options.name, values: false })
  const agents = Arr.getSomes(Arr.map(indexed?.inventory?.keys ?? [], (record) => {
    if (!Str.startsWith(textPrefix)(record)) return Option.none()

    const key = record.slice(textPrefix.length)

    return Option.map(fromKey(key), (agent) => ({ ...agent, key }))
  }))
  if (agents.length === 0) return []

  const { texts } = yield* Records.get(ens, { ...options, texts: Arr.map(agents, (agent) => agent.key) })

  return Arr.getSomes(Arr.map(agents, (agent) => {
    const value = texts?.[agent.key] ?? ""

    return value === "" ? Option.none() : Option.some({ ...agent, value })
  }))
})
