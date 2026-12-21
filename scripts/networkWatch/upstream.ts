import * as Effect from "effect/Effect"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Schema from "effect/Schema"

import { repositories } from "../contracts/sources.ts"
import type { Finding } from "./report.ts"

/** The deployment folders each pinned repository records the profiles' addresses in, and its moving branch. */
export const watchedDeployments = {
  "contracts-v2": { branch: "main", folders: ["contracts/deployments/mainnet", "contracts/deployments/sepolia"] },
  "ens-contracts-staging": { branch: "staging", folders: ["deployments/mainnet", "deployments/sepolia"] }
} as const

const Release = Schema.Struct({ tag_name: Schema.String })
const Comparison = Schema.Struct({
  ahead_by: Schema.Number,
  files: Schema.optionalKey(Schema.Array(Schema.Struct({ filename: Schema.String, status: Schema.String })))
})

/**
 * The deployment files a comparison changed under `folders`, as `status filename`. `contracts/deployments/mainnet`
 * also covers its dated siblings (`mainnet-adhoc`, `mainnet-redeploy-…`), where ENS records redeploys.
 */
export const deploymentChanges = (
  files: ReadonlyArray<{ readonly filename: string; readonly status: string }>,
  folders: ReadonlyArray<string>
): ReadonlyArray<string> =>
  files
    .filter(({ filename }) => folders.some((folder) => filename.startsWith(folder)))
    .map(({ filename, status }) => `${status} ${filename}`)

/** Latest releases and deployment records of the pinned repositories, compared with the pins. */
export const upstreamFindings = Effect.fn("upstreamFindings")(function*(token: string | undefined) {
  const client = (yield* HttpClient.HttpClient).pipe(
    HttpClient.mapRequest((request) =>
      HttpClientRequest.setHeaders(request, {
        accept: "application/vnd.github+json",
        "user-agent": "ensforge-network-watch",
        ...(token === undefined ? {} : { authorization: `Bearer ${token}` })
      })
    ),
    HttpClient.filterStatusOk
  )
  const json = (path: string) =>
    client.get(`https://api.github.com/repos/${path}`).pipe(Effect.flatMap((response) => response.json))

  const findings: Array<Finding> = []

  for (const key of ["contracts-v2", "ens-contracts"] as const) {
    const { repo, ref } = repositories[key]

    const latest = yield* json(`${repo}/releases/latest`).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Release)),
      Effect.result
    )
    if (latest._tag === "Failure") {
      findings.push({
        area: "upstream",
        kind: "unreachable",
        message: `${repo} latest release: ${latest.failure.message}`
      })
    } else if (latest.success.tag_name !== ref) {
      findings.push({
        area: "upstream",
        kind: "drift",
        message: `${repo} released ${latest.success.tag_name}; the profiles are pinned to ${ref}`
      })
    }
  }

  for (
    const [key, { branch, folders }] of Object.entries(watchedDeployments) as Array<
      [keyof typeof watchedDeployments, (typeof watchedDeployments)[keyof typeof watchedDeployments]]
    >
  ) {
    const { repo, commit } = repositories[key]

    const comparison = yield* json(`${repo}/compare/${commit}...${branch}`).pipe(
      Effect.flatMap(Schema.decodeUnknownEffect(Comparison)),
      Effect.result
    )
    if (comparison._tag === "Failure") {
      findings.push({
        area: "upstream",
        kind: "unreachable",
        message: `${repo} ${commit.slice(0, 8)}...${branch}: ${comparison.failure.message}`
      })
      continue
    }

    const changes = deploymentChanges(comparison.success.files ?? [], folders)
    if (changes.length > 0) {
      findings.push({
        area: "upstream",
        kind: "drift",
        message: `${repo} ${branch} changed deployment records since ${commit.slice(0, 8)}: ${changes.join(", ")}`
      })
    }
  }

  return findings
})
