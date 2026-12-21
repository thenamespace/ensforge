import { Array as Arr, Formatter } from "effect"

interface SmokeCall {
  readonly imports: string
  readonly call: string
  readonly expected: unknown
}

/**
 * One call per published package through its Promise API that needs no network, with the value it must return. A
 * call proves the package's code runs once installed, not only that its modules load. Each expected value is the
 * one the function's TSDoc example states.
 */
export const smokeCalls: Readonly<Record<string, SmokeCall>> = {
  "@ensforge/contracts": {
    imports: `import { Deployments } from "@ensforge/contracts";`,
    call: "Deployments.get({ chainId: 1 })?.v1?.contracts.registry",
    expected: "0x00000000000C2E074eC69A0dFb2997BA6C7d2e1e"
  },
  "@ensforge/sdk": {
    imports: `import { Name } from "@ensforge/sdk";`,
    call: `Name.namehashUnsafe("vitalik.eth")`,
    expected: "0xee6c4522aab0003e8d14cd40a6af439055fd2577951148c14b6cea9a53475835"
  },
  "@ensforge/react": {
    imports: `import { NameReads, Read } from "@ensforge/react";`,
    call: "Read.isRead(NameReads.get)",
    expected: true
  },
  "@ensforge/testing": {
    imports: `import { Accounts } from "@ensforge/testing";`,
    call: "Accounts.owner.address",
    expected: "0x70997970C51812dc3A010C7d01b50e0d17dc79C8"
  }
}

/** A module, run by Node as `.mjs`, that makes the smoke call of each of `names` and fails naming every wrong one. */
export const smokeModule = (names: ReadonlyArray<string>): string => {
  const calls = Arr.flatMap(names, (name): Array<SmokeCall> => {
    const call = smokeCalls[name]

    return call === undefined ? [] : [call]
  })

  return Arr.join(
    [
      ...Arr.map(calls, (call) => call.imports),
      "",
      "const wrong = [];",
      ...Arr.map(
        calls,
        (call) =>
          `if (JSON.stringify(${call.call}) !== ${
            Formatter.formatJson(Formatter.formatJson(call.expected))
          }) wrong.push(${Formatter.formatJson(call.call)} + " returned " + JSON.stringify(${call.call}));`
      ),
      "if (wrong.length > 0) throw new Error(wrong.join(\"\\n\"));",
      ""
    ],
    "\n"
  )
}
