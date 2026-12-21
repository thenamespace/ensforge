# AI docs

`LLMS.md` is generated from `ai-docs/src`. Every public package ships it as `AGENTS.md` and `CLAUDE.md`, with this
folder beside it as `ai-docs/`. Links in `LLMS.md` are relative to the package root, where `AGENTS.md` lands.

## Add content

1. Add or update markdown in `ai-docs/src/**/index.md` for section intro text.
2. Add examples as `.ts` files in the same folder.
3. Run `pnpm ai-docs` to regenerate `LLMS.md`.

## Source file conventions

- Use numeric filename prefixes to control ordering (`10_`, `20_`, etc).
- Files whose name starts with `0` are inlined in `LLMS.md` with their code. Other files become a link with their
  description, under "More examples".
- Start each example with a JSDoc block: `@title`, then a description of when to use it.
- A top-level section's `index.md` starts with its `##` heading.
- `fixtures` directories are ignored and not included in the generated documentation. Use them for any supporting
  code or data needed for examples.

## Guides

A section that would add a lot to `LLMS.md` can move one level down into its own guide. Add frontmatter with a `title`
and a `description` to the directory's `index.md`:

```md
---
title: "Reading records"
description: "Addresses, text records and content hashes in one request, single records, and strict reads."
---

Intro text for the guide.
```

`pnpm ai-docs` then writes the section to `LLMS.md` in that directory, with the `title` as its heading, and the
parent section links to it with the `title` and `description`. Links inside a guide are relative to the guide. Don't
edit these nested `LLMS.md` files, and commit them with the root one. `pnpm codegen:check` fails when one is stale.

## Example guidelines

Before writing an example, look at the existing examples in `ai-docs/src` to learn the style and conventions used in
this project. Also read the current `LLMS.md` to understand the content and style of the documentation.

**All code examples should be well commented**, explaining the how and why of the code, not just what the code is
doing. The goal is to teach users how to use the API.

**Code must represent real world usage and best practices.** Do not include toy examples that are not representative
of how the API should be used in practice.

- Use the Promise API (`@ensforge/sdk`) unless the example is about the Effect API (`@ensforge/sdk/effect`).
- Export the example as `program`, a function of the client and a name that returns a Promise:
  `export const program = async (ens: Ensforge.Ensforge, name: string) => …`. Make the client inside only when the
  example is about making one.
- Read configuration such as RPC URLs from the environment. Never hard-code it.

`pnpm typecheck` type-checks every example. The `@ensforge/ai-docs/devnet` Vitest project runs each `program` on the
`Mainnet` devnet of `@ensforge/testing` with the name of a seeded fixture, signing as alice. The `setups` map in
`ai-docs/test/examples.chain.test.ts` can give an example another fixture, a name nobody registered, another
signer, chain time that passes each wait its sends report (`passesTime`), or skip it when it needs an indexer
(`requires`). Run it with `pnpm vitest run --project @ensforge/ai-docs/devnet`.

Pull requests with only AI documentation changes do not need a changeset.

## Regeneration

`pnpm ai-docs` regenerates the root `LLMS.md` and every guide from content in `ai-docs/src`. Each package's build
copies them into the package (`node scripts/bin.ts copy-ai-docs`).
