/**
 * @title Reading with Suspense
 *
 * `useSuspenseRead` suspends until the value is there, so `data` is never
 * `undefined`. Failures throw to the nearest error boundary, and stay cached
 * until the boundary resets.
 */
import { EnsforgeProvider, ReadErrorResetBoundary, RecordsReads, useSuspenseRead } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { Component, createElement, type ReactNode, Suspense } from "react"

const Url = (props: { readonly name: string }) =>
  useSuspenseRead(RecordsReads.getText, { name: props.name, key: "url" }).data ?? "No URL"

// A minimal error boundary. Apps often use `react-error-boundary` instead.
class ErrorBoundary extends Component<
  { readonly onReset: () => void; readonly children?: ReactNode },
  { readonly failed: boolean }
> {
  override state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  override render() {
    if (!this.state.failed) return this.props.children

    return createElement("button", {
      onClick: () => {
        // Without the reset, the read would throw its cached failure again.
        this.props.onReset()
        this.setState({ failed: false })
      }
    }, "Try again")
  }
}

const Profile = (props: { readonly name: string }) =>
  // The reset boundary scopes the resets to the reads below it.
  createElement(ReadErrorResetBoundary, {
    children: ({ reset }) =>
      createElement(
        ErrorBoundary,
        { onReset: reset },
        createElement(Suspense, { fallback: "Loading" }, createElement(Url, props))
      )
  })

export const program = async (ens: Ensforge.Ensforge, name: string) =>
  createElement(EnsforgeProvider, { client: ens }, createElement(Profile, { name }))
