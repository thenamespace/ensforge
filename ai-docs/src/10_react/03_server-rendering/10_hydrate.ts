/**
 * @title Rendering prefetched reads
 *
 * An async server component prefetches, then renders the client components
 * inside a `HydrationBoundary`. Hooks below it render the prefetched values on
 * the server and while the browser hydrates, so both render the same HTML.
 */
import { EnsforgeProvider, HydrationBoundary, NameReads, Prefetch, useName } from "@ensforge/react"
import type { Ensforge } from "@ensforge/sdk"
import { createElement } from "react"

// A client component: in a server-components app, its module starts with
// "use client". It reads as usual and finds the value already cached.
const Owner = (props: { readonly name: string }) => {
  const { data } = useName({ name: props.name })

  return createElement("p", undefined, data?.owner ?? "No owner")
}

// A server component, such as a Next.js page. `EnsforgeProvider` usually sits
// in the root layout, in a "use client" module; it is inline here to keep the
// example in one file.
const Page = async (props: { readonly ens: Ensforge.Ensforge; readonly name: string }) => {
  const prefetch = Prefetch.make()
  await Prefetch.read(prefetch, props.ens, NameReads.get, { name: props.name })

  return createElement(
    EnsforgeProvider,
    { client: props.ens },
    createElement(
      HydrationBoundary,
      { state: Prefetch.dehydrate(prefetch) },
      createElement(Owner, { name: props.name })
    )
  )
}

// The page prefetches when it renders: calling it runs the read.
export const program = async (ens: Ensforge.Ensforge, name: string) => Page({ ens, name })
