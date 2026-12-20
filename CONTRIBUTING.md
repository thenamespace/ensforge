# Contributing to ensforge

Bug fixes, features, tests and documentation are welcome. For a large change, open an issue first so we can agree on
the approach.

Read [AGENTS.md](./AGENTS.md) too. It is the full guide to the repository's rules and commands, for people and coding
agents alike.

## Prerequisites

- Node.js 26, pinned in `.node-version`. The published packages support Node.js 22.19 and later.
- pnpm 12, pinned in `package.json` (`packageManager`). Run `corepack enable` to use it.
- anvil 1.10.1 for the chain tests: `foundryup --install v1.10.1`. `pnpm --filter @ensforge/sdk exec devnet doctor`
  checks it.
- Docker for the services lane (`pnpm test:services`) only.

## Setup

```sh
pnpm install
pnpm check
```

`pnpm install` installs the Git hooks (lefthook) and patches TypeScript 7 with the
[Effect language service](https://github.com/Effect-TS/tsgo), so type checking reports Effect diagnostics. Packages
export their source during development, so nothing needs a build first.

Editors: in VS Code, install the recommended extensions (dprint, Oxc, Vitest and TypeScript Native Preview). In Zed,
the project settings in `.zed/` install the dprint, Oxc and tsgo extensions and format with dprint on save.

## Repository structure

```text
packages/contracts/  @ensforge/contracts: ENS ABIs, deployment addresses, roles and interface IDs
packages/sdk/  @ensforge/sdk: the SDK for ENS, with a Promise API and an Effect API
packages/react/  @ensforge/react: React hooks for the SDK
scripts/       repository tooling: checks, code generation, release checks, lint rules
scratchpad/    ad hoc probes (ignored by git)
.changeset/    pending release notes
legacy/        the 1.2.0 tree, for reference during the 1.3.0 rewrite (deleted before 1.3.0 ships)
```

Keep a change within the package that owns the behaviour. Never change or import anything under `legacy/`.

## Workflow

1. Branch from `main`. Keep one change per branch and pull request.
2. Make the change with its tests and docs.
3. Run the narrowest checks that cover it while you work (see [Validation](./AGENTS.md#validation)), then
   `pnpm check` before you push. It runs everything CI runs.
4. Add a changeset if a consumer of a published package can observe the change.
5. Open a pull request and fill in the template.

The Git hooks format and lint staged files on commit, check the commit message, and run lint, type checking and tests
before a push.

### Commits and pull requests

Use [Conventional Commits](https://www.conventionalcommits.org) with an optional kebab-case scope:

```text
feat(sdk): resolve avatars from NFT records
fix(sdk): keep the coin type of an EVM address
docs: explain the release workflow
```

commitlint checks commit messages: the commit-msg hook locally, and CI's `Commits` job for every commit in a pull
request. Pull requests merge with a merge commit, so each commit lands on `main` as written. Keep them small and
self-contained. The PR title names the merge and follows the same format (the `PR title` workflow checks it).

### Changesets

Add a changeset for every change a consumer of a published `@ensforge/*` package can observe:

```sh
pnpm changeset
```

Pick the packages and the bump (`patch` for fixes, `minor` for features, `major` for breaking changes) and write one
sentence for the changelog. The published packages version together as one fixed group. Tests, docs, tooling and
private packages need no changeset.

## Tests

- Each package keeps its tests in `test/`, mirroring `src/`, written with `@effect/vitest`. Packages export their
  source during development, so tests need no build.
- No test doubles: use real implementations and test layers. No fixed sleeps, polling races or retries.
- Tests that need a chain run on the `devnet` package: `packages/sdk/test/chain/**/*.chain.test.ts`, in the
  `@ensforge/sdk/devnet` projects. The devnets are declared in `packages/sdk/test/devnet/`. A test runs on `Mainnet`
  unless its name ends in `.v1.chain.test.ts` (`V1Live`) or `.sepolia.chain.test.ts` (`Sepolia`).
- Each devnet seeds the fixtures in `packages/sdk/test/devnet/fixtures/`: named states that serve the cases of
  the edge-case catalog (`packages/sdk/test/fixtures/catalog/*.json`, one file per axis). Tests select them with `l1.fixtures.forCase("O08")` and the like.
- The devnet deploys the committed artifacts in `packages/sdk/test/devnet/artifacts/`. `pnpm devnet:artifacts`
  re-derives them from the pinned sources in `scripts/devnetArtifacts/`. Runtime artifacts (code copied from mainnet)
  keep their committed code unless `ENSFORGE_MAINNET_RPC_URL` is set.
- Every test has 10 seconds. A test that needs longer belongs in smaller tests or a hook.
- Type tests live in `typetest/` (`*.tst.ts`, tstyche). TSDoc examples run with `pnpm test:docs`.
- `pnpm type-cost` type-checks the app code in each package's `typeperf/` against the build and fails when one
  scenario costs 2% more type instantiations than its baseline. Run `pnpm type-cost --update` when a change is
  deliberate, and commit the new `baseline.json`.
- `pnpm api-parity` fails when a module of `@ensforge/sdk` exports a name in its Promise API (`src/<Module>.ts`) but
  not in its Effect API (`src/effect/<Module>.ts`), or the other way round.
- `pnpm mutation` runs Stryker over the targets in each package's `mutation/targets.json`: the files to mutate, the
  unit and chain tests that must kill the mutants, and the score below which the run fails. `--target <name>` runs
  one, `--list` prints them, and `--dry-run` only runs the tests once. Reports go to `reports/mutation/<target>/`.
  Stryker works in a copy under `.stryker-tmp/`, so the sources are never changed. CI runs every target nightly.
- `pnpm test:services` runs the services lane: the bigname indexer in Docker, indexing the devnet, compared with the
  chain through ensforge (`packages/sdk/test/services/`). It also tests the writes whose checks need an indexer, and
  React's indexer hooks (`packages/react/test/services/`). It
  needs Docker. The first run builds bigname's image
  from source, which takes several minutes. It is not part of `pnpm check`; CI runs it weekly and on pull requests
  that change the lane or the devnet.

## API stability

Every public export has a `@stability` tag in its TSDoc, and `pnpm docs:check` fails on a missing one.

| Tag            | Promise under semver                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------- |
| `stable`       | Breaking changes only in a major release, after a deprecation in a minor one.                   |
| `experimental` | A complete feature whose design may still change. Breaking changes can land in a minor release. |
| `unstable`     | Building blocks that can change or be removed in any minor release, described in its changeset. |

Patch releases never break any tag. Promoting an export to `stable` is a minor change with a changeset.

## Releases

1.3.0 is being written on the `feat/1.3` branch. The release workflow, its checks and the npm trusted publishing setup
are added before it ships, and this section will describe them.

## Security

Never report a vulnerability in a public issue or pull request. See [SECURITY.md](./SECURITY.md).

## License

By contributing, you agree that your contributions are licensed under the [Apache License 2.0](./LICENSE).
