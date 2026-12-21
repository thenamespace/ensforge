/**
 * @title Reviewing a write before sending it
 *
 * Plan a write with `usePrepare` to show its steps and warnings, and to
 * disable the button while it cannot be planned. Then send it with `useWrite`,
 * which sends any write or several writes merged into one plan.
 */
import { EnsforgeProvider, usePrepare, useWrite } from "@ensforge/react"
import { type Ensforge, Records, Resolver } from "@ensforge/sdk"
import { createElement, Fragment } from "react"

const Review = (props: { readonly name: string }) => {
  // Two writes merged into one plan. A write is a value: making it again on
  // each render plans it once, since plans are cached by the writes' keys.
  const writes = [
    Resolver.set({ name: props.name, resolver: "default" }),
    Records.set({ name: props.name, texts: { url: "https://example.com" } })
  ] as const
  const plan = usePrepare(writes)
  const { sendAsync, isPending } = useWrite()

  const confirm = async () => {
    // `sendAsync` settles with this send's own outcome, so the caller can
    // navigate away once it is confirmed.
    const result = await sendAsync(writes)
    return result.hash
  }

  // Planning fails before any prompt when the signer lacks permission.
  if (plan.error !== undefined) return plan.error.message
  if (plan.data === undefined) return "Planning"

  return createElement(
    Fragment,
    undefined,
    plan.data.steps.map((step) => createElement("p", { key: step.id }, step.description)),
    plan.data.warnings.map((warning) => createElement("p", { key: warning.code }, warning.message)),
    createElement("button", { onClick: () => void confirm(), disabled: isPending }, "Confirm")
  )
}

export const program = async (ens: Ensforge.Ensforge, name: string) =>
  createElement(EnsforgeProvider, { client: ens }, createElement(Review, { name }))
