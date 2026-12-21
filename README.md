# ensforge

The SDK for ENS (Ethereum Name Service): look up names, read and write their records, and register and manage
names. It works on ENSv1 and ENSv2 alike, with a Promise API and an optional Effect API.

> 1.3.0 is a rewrite, in progress on the `feat/1.3` branch. The published release is 1.2.0; its docs are at
> [ensforge.com/docs](https://ensforge.com/docs).

## Packages

| Package                                                 | Description                                     |
| ------------------------------------------------------- | ----------------------------------------------- |
| [`@ensforge/sdk`](./packages/sdk/README.md)             | The SDK: names, records, registration, accounts |
| [`@ensforge/contracts`](./packages/contracts/README.md) | ENS ABIs, interfaces and deployment addresses   |
| [`@ensforge/react`](./packages/react/README.md)         | React hooks for the SDK                         |
| [`@ensforge/testing`](./packages/testing/README.md)     | An ENS devnet for app tests, with seeded names  |

`@ensforge/react` joins this branch as the rewrite reaches it.

## Agent skill

Install the skill so your coding agent uses ensforge and the guides bundled with the installed version:

```sh
npx skills add thenamespace/ensforge
```

Or point your agent at [`skills/ensforge/SKILL.md`](./skills/ensforge/SKILL.md).

## Contributing

Requires Node.js 26.15.1 or later and pnpm 12.

```sh
pnpm install
pnpm check
```

See [CONTRIBUTING.md](./CONTRIBUTING.md) for the workflow and [SECURITY.md](./SECURITY.md) to report a
vulnerability.

## License

[Apache-2.0](./LICENSE)
