# ensforge documentation

ensforge is the SDK for ENS, the Ethereum Name Service. It looks up names, reads and writes their records, and
registers and manages names. It handles ENSv1 and ENSv2 names alike, so your code never chooses between them.

The public API is a Promise API, in the style of viem: `import { Ensforge, Records } from "@ensforge/sdk"`. Every
function takes an `Ensforge` client first and returns a Promise. An optional Effect API at `@ensforge/sdk/effect`
mirrors it module by module. Its functions return an `Effect` that needs the `Ensforge` service. Use it only when your
application is written with Effect.

When you work in a project that depends on ensforge, use these guides and the installed packages. Avoid other copies
of the ENS documentation or older ensforge releases: their APIs differ.

- The guides below explain each task and link to runnable examples. Links are relative to this file.
- The [API reference](./ai-docs/reference/README.md) lists every export of each package.
- The package's `src/` directory holds the source. Each module's TSDoc describes its functions, errors and gotchas.

The packages:

- `@ensforge/sdk`: names, records, primary names, registration, writes and errors.
- `@ensforge/contracts`: the ENS contract ABIs, deployments, roles and interface IDs.
- `@ensforge/react`: React hooks over the sdk.
- `@ensforge/testing`: an ENS devnet for your application's tests.

**Note**: The examples contain comments for illustration. In practice, you would not include these comments in your
code.
