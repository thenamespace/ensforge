import { createRouter } from "@tanstack/react-router"

import { ErrorPage } from "./features/shell/screens/error-page.tsx"
import { NotFound } from "./features/shell/screens/not-found.tsx"

import { routeTree } from "./routeTree.gen.ts"

export function getRouter() {
  return createRouter({
    routeTree,
    defaultPreload: "intent",
    scrollRestoration: true,
    defaultErrorComponent: ErrorPage,
    defaultNotFoundComponent: NotFound
  })
}
