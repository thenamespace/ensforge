/**
 * Where every devnet artifact comes from. `devnet-artifacts` re-derives each one from these pinned sources and
 * writes `packages/sdk/test/devnet/artifacts/<name>.json`; `--check` fails when a committed file no longer matches.
 */
import type { Source } from "./Source.ts"
import { ensV1 } from "./sources/ensV1.ts"
import { ensV2 } from "./sources/ensV2.ts"
import { mocks } from "./sources/mocks.ts"
import { namespaces } from "./sources/namespaces.ts"

/** Artifact name (its path under `artifacts/`, without `.json`) → source. */
export const sources: { readonly [name: string]: Source } = { ...ensV1, ...ensV2, ...mocks, ...namespaces }
