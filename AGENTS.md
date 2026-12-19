# ensforge repository guide

ensforge is the SDK for ENS (Ethereum Name Service). It is a pnpm workspace written in TypeScript 7 with Effect v4,
laid out like the Effect repository. Read this file before changing anything, then load the skills under
[Skills](#skills) that match the task.

## Product rules

- The public API is viem-style Promises. The Effect API (`@ensforge/sdk/effect`) is optional and mirrors it.
- Effect is how the packages are built. Never describe the product as "Effect-native".
- Users never choose between ENSv1 and ENSv2: ensforge handles both.
- ABIs, interfaces and addresses live in `@ensforge/contracts`. No other package defines an ABI or a fragment.

## Workspace map

- `packages/sdk`: `@ensforge/sdk`. The Promise API (`.`) and the Effect API (`./effect`) mirror each other;
  `src/internal/` holds the one implementation. Barrels, the exports maps and `src/internal/version.ts` are generated
  by `pnpm codegen`.
- `packages/*`: more publishable packages, each with its own public boundary (`@ensforge/contracts`,
  `@ensforge/react`, as the rewrite adds them).
- `scripts/`: the repository's tooling, one Effect CLI (`node scripts/bin.ts <command>`): checks, code generation,
  release checks, and the ensforge oxlint rules (`scripts/oxlint/`).
- `scratchpad/`: ad hoc probes: `scratchpad/<name>.ts`, run with `node`, deleted afterwards. Git ignores everything
  there but its skeleton.
- `.changeset/`: pending release notes.
- `legacy/`: the 1.2.0 tree, kept only as a reference during the 1.3.0 rewrite. It is deleted before 1.3.0 ships.
  Never import from it, edit it or fix it. Every tool ignores it.

Dependencies point inward toward `@ensforge/sdk`. Framework adapters may depend on the sdk; the sdk never depends on
React or an application runtime.

## Commands

| Command              | What it does                                                                       |
| -------------------- | ---------------------------------------------------------------------------------- |
| `pnpm check`         | Everything CI runs, in order. Run it before every push.                            |
| `pnpm typecheck`     | Type-check everything with tsrs (TypeScript 7 and Effect diagnostics)              |
| `pnpm lint`          | oxlint with Effect's and ensforge's rules, then the scripts lint                   |
| `pnpm format`        | Format with dprint (`format:check` only checks)                                    |
| `pnpm test`          | Run every Vitest project once (`test:watch` for watch mode)                        |
| `pnpm test:types`    | Type tests (`packages/*/typetest/*.tst.ts`) with tstyche                           |
| `pnpm test:docs`     | Run the `ts import.meta.vitest` examples in TSDoc                                  |
| `pnpm docs:check`    | Check TSDoc against the documentation rules                                        |
| `pnpm circular`      | Fail on import cycles between modules                                              |
| `pnpm codegen`       | Regenerate barrels, exports maps and version modules (`codegen:check` only checks) |
| `pnpm build`         | `tsc -b`, then each package's build                                                |
| `pnpm check:dist`    | Type-check the built declarations like a consumer                                  |
| `pnpm pack:check`    | Pack each package and check it with publint and attw                               |
| `pnpm release:build` | The publish build: `stripInternal` on, clean build, then `check:dist`              |
| `pnpm changeset`     | Record a change to a published package                                             |

`pnpm typecheck:tsc` runs the official `tsc` and is for CI. Agents use `pnpm typecheck`.

`pnpm release:build` edits `tsconfig.base.json` to turn `stripInternal` on. Run `git checkout tsconfig.base.json`
after it locally.

CI (`.github/workflows/ci.yml`) runs `Static`, `Commits`, `Types`, `Build` and `Unit` in parallel behind a `Gate`
job. `Unit` runs on the Node in `.node-version` and on 22.19.0, the oldest Node the packages support. `Required` is
the one check the ruleset needs.

## Validation

Use the narrowest validation that covers the change, then `pnpm check` before pushing:

| Change                         | Validation                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------- |
| Source or tests                | `pnpm lint:fix`, `pnpm format`, `pnpm test <file>`, `pnpm typecheck`         |
| Public API                     | Also `pnpm docs:check`, and `pnpm codegen` when a module is added or removed |
| Type-level behaviour           | `pnpm test:types <file>`, `pnpm typecheck`                                   |
| TSDoc examples                 | `pnpm test:docs <file>`, `pnpm docs:check`                                   |
| Exports, `package.json`, build | `pnpm build`, `pnpm check:dist`, `pnpm pack:check`                           |
| Workflows                      | `uvx zizmor --offline --config .github/zizmor.yml .github`, `actionlint`     |
| Docs only                      | `pnpm format`                                                                |

Report every command you could not run.

## Tooling

Configuration lives at the root: `dprint.json`, `.oxlintrc.json`, `tsconfig.base.json` (compiler options and the
Effect language service), `tsconfig.packages.json` and `tsconfig.tests.json` (project references),
`vitest.config.ts`, `vitest.docs.ts`, `tstyche.json`, `jsdocs.config.json`, `lefthook.yml`, `commitlint.config.ts`.

TypeScript is TypeScript 7 (tsgo), patched with the Effect language service by `pnpm install` (`effect-tsgo patch`),
so `pnpm typecheck` reports Effect diagnostics. Fix what they flag. Silence one only when the flagged pattern is the
point, for the next line only (`// @effect-diagnostics-next-line <rule>:off`). Unstable and experimental APIs used on
purpose are allowlisted in `tsconfig.base.json`.

oxlint is not type-aware. It runs Effect's own rules (`@effect-kit/oxc`): import modules (`effect/Effect`), not
barrels; relative imports end in `.ts`; `Array<T>`, not `T[]`. The ensforge rules (`scripts/oxlint/`) keep the sdk's
layers apart:

- Only `src/internal/run.ts` runs effects (`ensforge/no-effect-run`).
- A feature imports only its own or its ancestors' `internal/` (`ensforge/no-foreign-internal`).
- The sdk never imports React, and `@ensforge/contracts` never imports Effect.

Never disable a rule file-wide. `pnpm lint` passes `--disable-nested-config` so the configs under `legacy/` are never
loaded.

Packages export their source during development (`"./*": "./src/*.ts"`) and their build when published
(`publishConfig.exports` → `dist`), so tests and type checks never need a build. Builds are `tsc -b` plus Babel's
pure-call annotations, so bundlers tree-shake them like Effect.

Editors: VS Code settings and extensions are in `.vscode/`, Zed settings in `.zed/`. Both format with dprint and lint
with oxc.

## Repository scripts

Every repository script is a command of the Effect CLI in `scripts/`: `scripts/commands/<name>.ts`, registered in
`scripts/cli.ts` and run as `node scripts/bin.ts <name>`. Root `package.json` scripts call it. No JavaScript under
`scripts/`: `pnpm lint` fails on `.js`, `.mjs` and `.cjs` files there.

- Keep commands thin: flags and wiring in the command, logic in exported functions that `scripts/test/` tests with
  real temporary folders (`FileSystem.makeTempDirectoryScoped`).
- Fail with the CLI's errors (`CheckFailed` for problems found, `ToolFailed` for a tool that failed). `scripts/bin.ts`
  reports them and sets the exit code. Run other tools through the `Tools` service.
- Add a command with its first real use, not before.

## Dependencies

- Every external dependency is pinned exactly in the `pnpm-workspace.yaml` catalog and referenced as `catalog:`.
  Published packages write their peer ranges by hand (`"effect": "^4.2.1"`). `effect` is a peer of every library.
- Take the newest release that is at least a day old. pnpm enforces this (`minimumReleaseAge`), except for `effect`,
  `@effect/*`, `@effect-kit/*` and `devnet`.
- Dependency install scripts are denied unless listed in `allowBuilds`.
- Never add Prettier, ESLint, Husky, lint-staged, tsup, Rollup or Turborepo.

## Code guidelines

Load the `effect-conventions` skill before writing or reviewing code.

- Name things for what they are in the domain, consistently: one name per concept.
- Use what exists before writing a helper: viem, Effect (`Array`, `String`, `Option`, `Schema`, `Predicate`, …),
  `@ensforge/contracts`, then the sdk's own modules. Never create catch-all `utils` or `helpers`.
- Inline one-off logic. Extract only substantial or reused logic into a specifically named module.
- Separate logical blocks with a blank line (setup, validation, execution, result). dprint does not insert them.
- Public functions declare their signatures explicitly, as Effect does.
- Every export of a published package has TSDoc with `@since`, `@category` and `@stability`, and examples as
  `**Example** (Title)` sections with a `ts import.meta.vitest` fence.
- Comments explain why, not what.

## Tests

Tests live in each package's `test/` folder, mirroring `src/`. They import the package by name and use
`@effect/vitest` (`it.effect`, `assert`), never `vitest` directly. Write the tests a behaviour needs: the documented
contract, its failure cases and regressions. Leave what the type checker proves to `typetest/`.

The landmines rules are enforced: no test doubles, no fixed sleeps (`TestClock`, or await a signal), no polling
races, and test file names (`*.test.ts`, fixtures `*.fixture.ts`, helpers `*.test-utils.ts`). Every test has 10 s
(`testTimeout` in `vitest.config.ts`).

- Unit tests live in `test/unit/` and run in the `@ensforge/sdk` project.
- Internal modules are reached through the `tsconfig.tests.json` path aliases (`@ensforge/sdk/internal/...`), and
  only when no public function carries the behaviour yet.
- Tests that need a chain run only on the owner's `devnet` package.

## Commits and pull requests

Conventional Commits with kebab-case scopes (`feat(sdk): resolve avatars`). PRs merge with a merge commit, so every
commit lands on `main`. commitlint checks each one (the commit-msg hook, and CI's `Commits` job), and the `PR title`
workflow checks the title, which names the merge. Add a changeset for every change a consumer of a published package
can observe.

## Docs

Product docs live in `apps/docs` (added later in the rewrite). Package READMEs stay short and link to them. Write
plain, short sentences with one fact per sentence. No marketing words, em dashes or exclamation marks. Take facts only
from the source, the tests or a cited spec.

## Skills

Installed globally (`npx skills add envoy1084/skills`). Repository-specific skills go in `.agents/skills/`.

| Skill                 | Load it when                                               |
| --------------------- | ---------------------------------------------------------- |
| `effect-conventions`  | Writing, reviewing, documenting or testing any Effect code |
| `package-development` | Adding, renaming or publishing a workspace package         |
| `dependencies`        | Adding, upgrading or removing a dependency                 |
| `changesets`          | A change affects a published package                       |
| `testing-guidelines`  | Writing, changing or deleting a test                       |

## Learning more about Effect

Before writing Effect code, read `node_modules/effect/AGENTS.md` completely and follow its links when needed. For
anything it does not cover, search `node_modules/effect/src`. Never rely on Effect v3 knowledge.
