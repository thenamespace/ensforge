import { Deployments } from "@ensforge/contracts"
import { Command, Flag } from "effect/cli"
import * as Config from "effect/Config"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Redacted from "effect/Redacted"
import { type Chain, createPublicClient, http, type PublicClient } from "viem"
import * as chains from "viem/chains"

import { CheckFailed, SetupError, ToolFailed } from "../errors.ts"
import { canaryFindings } from "../networkWatch/canaries.ts"
import { codeFindings, namespaceAddresses, networkFindings } from "../networkWatch/chain.ts"
import { namespaceFindings } from "../networkWatch/namespace.ts"
import { type Area, type Finding, renderReport } from "../networkWatch/report.ts"
import { upstreamFindings } from "../networkWatch/upstream.ts"
import { specFindings } from "./openapi.ts"

const areas: ReadonlyArray<Area> = [
  "upstream",
  "code",
  "proxies",
  "controllers",
  "factories",
  "l2",
  "namespace",
  "canary",
  "indexer"
]

const run = Effect.fn("networkWatch")(
  function*(reportFile: Option.Option<string>) {
    const fs = yield* FileSystem.FileSystem

    const rpc = (name: string) => Config.option(Config.Redacted(name)).pipe(Effect.map(Option.map(Redacted.value)))
    const urls = new Map<number, string | undefined>([
      [Deployments.mainnet.chainId, Option.getOrUndefined(yield* rpc("ENSFORGE_MAINNET_RPC_URL"))],
      [Deployments.sepolia.chainId, Option.getOrUndefined(yield* rpc("ENSFORGE_SEPOLIA_RPC_URL"))]
    ])
    const token = Option.getOrUndefined(yield* rpc("GITHUB_TOKEN"))

    // L2s, and Ethereum without a configured RPC, use the chain's public RPC from viem.
    const known = new Map<number, PublicClient>()
    const clients = (chainId: number): PublicClient | undefined => {
      const cached = known.get(chainId)
      if (cached !== undefined) return cached

      const chain = (Object.values(chains) as ReadonlyArray<Chain>).find((candidate) => candidate.id === chainId)
      if (chain === undefined) return undefined

      const client = createPublicClient({ chain, transport: http(urls.get(chainId), { retryCount: 3 }) })
      known.set(chainId, client)

      return client
    }

    const mainnet = clients(Deployments.mainnet.chainId)
    const sepolia = clients(Deployments.sepolia.chainId)
    if (mainnet === undefined || sepolia === undefined) {
      return yield* SetupError.make({ message: "viem has no mainnet or Sepolia chain" })
    }

    const ethereum = (chainId: number) => urls.has(chainId)
    const located = [...namespaceAddresses("mainnet"), ...namespaceAddresses("testnet")]

    // bigname defines its API, so a field the sdk decodes and its live spec no longer declares is drift.
    const openapiDrift = specFindings(true).pipe(
      Effect.map(({ findings }) =>
        findings.filter(({ fatal }) => fatal).map(({ line }): Finding => ({
          area: "indexer",
          kind: "drift",
          message: `OpenAPI: ${line}`
        }))
      ),
      Effect.catch((error) =>
        Effect.succeed<ReadonlyArray<Finding>>([{
          area: "indexer",
          kind: "unreachable",
          message: `OpenAPI specs: ${error._tag === "ToolFailed" ? error.tool : error.message}`
        }])
      )
    )

    const findings = (yield* Effect.all([
      upstreamFindings(token),
      networkFindings(Deployments.mainnet, mainnet),
      networkFindings(Deployments.sepolia, sepolia),
      codeFindings("code", located.filter(({ chainId }) => ethereum(chainId)), clients),
      codeFindings("l2", located.filter(({ chainId }) => !ethereum(chainId)), clients),
      namespaceFindings,
      canaryFindings({
        mainnet: urls.get(Deployments.mainnet.chainId),
        sepolia: urls.get(Deployments.sepolia.chainId)
      }),
      openapiDrift
    ], { concurrency: "unbounded" })).flat()

    const report = renderReport({ date: new Date().toISOString().slice(0, 10), areas, findings })
    yield* Console.log(report)
    if (Option.isSome(reportFile)) yield* fs.writeFileString(reportFile.value, report)

    const drift = findings.filter((finding) => finding.kind === "drift")
    if (drift.length > 0) {
      return yield* CheckFailed.make({
        check: "network-watch",
        problems: drift.map((finding) => `${finding.area}: ${finding.message}`)
      })
    }

    const unreachable = findings.filter((finding) => finding.kind === "unreachable")
    if (unreachable.length > 0) {
      return yield* ToolFailed.make({
        tool: "network-watch",
        output: `${unreachable.length} checks could not run; the report lists them`
      })
    }
  },
  Effect.catchTags({
    ConfigError: (cause) => SetupError.make({ message: String(cause) }),
    PlatformError: (cause) => SetupError.make({ message: String(cause) })
  })
)

export const networkWatch = Command.make("network-watch", {
  report: Flag.String("report").pipe(
    Flag.optional,
    Flag.withDescription("Also write the Markdown report to this file")
  )
}, ({ report }) => run(report)).pipe(
  Command.withDescription(
    "Compare @ensforge/contracts with upstream, the chains and Namespace, and run the sdk's canary reads (reads only)"
  )
)
