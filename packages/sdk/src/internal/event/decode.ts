import * as Abis from "@ensforge/contracts/Abis"
import { type Abi, type Log, parseEventLogs } from "viem"

import type * as Ensforge from "../../Ensforge.ts"
import type * as Event from "../../Event.ts"
import { categorize, type KnownContracts, knownContracts, nameOf, nodeOf, protocolOf } from "./classify.ts"

// Events are read by name with untyped arguments: a plain `Abi` spares the type checker a union over every event.
const events: Abi = Abis.shared.events

/**
 * The ENS events among `logs`, in their order. Logs that are not ENS events, that do not decode, or that are still
 * pending are skipped. `name` is the name of events that do not spell one, when the caller knows it.
 *
 * @internal
 */
export const decodeLogs = (
  known: KnownContracts,
  logs: ReadonlyArray<Log>,
  name?: string | undefined
): Array<Event.Event> => {
  const decoded: Array<Event.Event> = []
  // `strict` drops logs whose indexed layout differs from the ABI's, such as ERC-20 transfers sharing a topic.
  for (const log of parseEventLogs({ abi: events, logs: [...logs], strict: true })) {
    // Decoded arguments are keyed by parameter name: every ENS event names its parameters.
    const args = (log.args ?? {}) as Readonly<Record<string, unknown>>
    const kind = categorize(known, log.eventName, args)
    if (kind === undefined || log.blockNumber === null || log.transactionHash === null) continue

    decoded.push({
      ...kind,
      event: log.eventName,
      protocol: protocolOf(known, log.eventName, log.address),
      contract: log.address,
      name: nameOf(known, log.eventName, log.address, args) ?? name ?? null,
      node: nodeOf(args),
      args,
      blockNumber: log.blockNumber,
      transactionHash: log.transactionHash,
      logIndex: log.logIndex ?? 0
    })
  }

  return decoded
}

/** @internal */
export const decode = (ens: Ensforge.Ensforge, options: Event.decode.Parameters): Array<Event.Event> =>
  decodeLogs(knownContracts(ens.deployment), [
    ...options.logs ?? [],
    ...(options.receipts ?? []).flatMap((receipt) => receipt.logs)
  ])
