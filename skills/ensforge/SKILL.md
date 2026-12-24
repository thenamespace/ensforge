---
name: ensforge
description: Use ensforge to read, register and manage ENS names in TypeScript. Use when an app resolves ENS names or addresses, reads or writes records, sets primary names, registers or renews .eth names, manages subnames, roles or resolvers, sends ENS transactions through a wallet or smart account, or tests ENS features on a local devnet.
---

# Using ensforge

Find the workspace that uses ENS. Check its package manager and the installed version of `@ensforge/sdk`.
If you are adding ensforge, add `@ensforge/sdk`, `viem` and `effect`; add `@ensforge/react` for React apps and
`@ensforge/testing` (unstable) for tests on a local ENS devnet.

Read `node_modules/@ensforge/sdk/AGENTS.md` in full. Follow its links for the task at hand.
The guides, examples, API reference (`ai-docs/reference/`) and source in that package match the installed version.

- If dependencies are hoisted, resolve `@ensforge/sdk/package.json` from the workspace and look alongside it.
- If the package predates the bundled guides (1.2 and earlier), use the [online docs](https://ensforge.com/llms.txt)
  and check each signature against the installed types first.
- When configuring an agent for the project, add a short pointer to the installed guide in the project's
  instructions. Keep the existing instructions.

## Writing code with ensforge

- Use the Promise API from `@ensforge/sdk` (`Records.getAddress(ens, { name })`). Use the Effect API from
  `@ensforge/sdk/effect` only in code that already uses Effect.
- Make one client with `Ensforge.make` and pass it to every call. Do not branch on ENSv1 or ENSv2: ensforge
  handles both.
- Send writes with `Write.send`. Check `Plan.preview` or `Write.simulate` before sending anything a user did not
  ask for.
- Handle failures by their tag and reason (`error.reason._tag`), as the errors guide shows.

## Working with existing code

Read the call sites and run the existing tests before changing them. Code written for ensforge 1.2
(`ens.record.get(...)`) needs the 1.3 shapes: follow the "Upgrading from 1.2" guide linked from `AGENTS.md`. Run
the affected tests afterwards and report any failure you can still reproduce.
