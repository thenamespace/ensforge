# Writing with hooks

Write hooks return a `WriteResult`: `send`, `sendAsync`, `status`, `isPending`, `data`, `error`, `steps` and `reset`.
Each named hook, such as `useSetRecords`, `useRegister` or `useTransferName`, builds its write from options and sends
it with `Write.send`. `useWrite` sends any write, or several writes planned in order as one plan.

- The client needs a signer: a `wallet`, a local `account`, or a client from `fromConfig` (`@ensforge/sdk/Wagmi`).
- `send` puts the outcome in the hook's state. `sendAsync` also returns a Promise of this send's own outcome.
- `steps` lists the plan's progress, one event per step change: `waiting`, `submitted`, `confirmed`, `failed`.
- Once a send succeeds, the reads of the names and addresses it touched refresh: chain reads at once, indexer reads
  once the indexer reports the write's block.
- `reset` clears the state. It never interrupts a send.
- A send keeps the client it started with, and goes on when the provider gets another client or unmounts.
- `usePrepare` plans a write without sending it, for a review screen. It plans again when a name it is about, that
  name's parent or the account changes.

## Saving records

Send a write from a form with a named write hook. The hook's state follows
the latest send, and `steps` shows its progress.

```ts
import { EnsforgeProvider, useSetRecords, useText } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { createElement } from "react"

const UrlForm = (props: { readonly name: string }) => {
  const url = useText({ name: props.name, key: "url" })
  const { send, isPending, status, error, steps } = useSetRecords()

  const save = (value: string) =>
    // The options of `Records.set`: `null` deletes a record. The send checks
    // the signer's permission before the wallet prompt.
    send({ name: props.name, texts: { url: value === "" ? null : value } })

  return createElement(
    "form",
    {
      onSubmit: (event: { preventDefault: () => void; currentTarget: HTMLFormElement }) => {
        event.preventDefault()
        save(new FormData(event.currentTarget).get("url")?.toString() ?? "")
      }
    },
    // Once the send succeeds, `useText` reads the record again on its own.
    createElement("input", { name: "url", defaultValue: url.data ?? "" }),
    createElement("button", { type: "submit", disabled: isPending }, "Save"),
    // The latest step event, such as `submitted` while the transaction is mined.
    isPending ? createElement("p", undefined, steps.at(-1)?.status ?? "waiting") : null,
    // A typed error, such as `AuthorizationError` when the signer may not set
    // records, or `WalletError` when the user rejects the prompt.
    status === "error" ? createElement("p", undefined, error?.message) : null
  )
}

// The provider's client must have a signer, such as `fromConfig(config)` from `@ensforge/sdk/Wagmi`
// in a wagmi app, or `Ensforge.make({ chain, wallet })`.
export const program = async (ens: Ensforge.Ensforge, name: string) =>
  createElement(EnsforgeProvider, { client: ens }, createElement(UrlForm, { name }))
```

## More examples

- **[Reviewing a write before sending it](./10_review-and-send.ts)**:
  Plan a write with `usePrepare` to show its steps and warnings, and to
  disable the button while it cannot be planned. Then send it with `useWrite`,
  which sends any write or several writes merged into one plan.
