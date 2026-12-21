/**
 * @title Saving records
 *
 * Send a write from a form with a named write hook. The hook's state follows
 * the latest send, and `steps` shows its progress.
 */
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
