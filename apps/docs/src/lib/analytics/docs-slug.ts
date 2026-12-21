import { useLocation } from "@tanstack/react-router"

import { docsRoute } from "../shared.ts"

/** The docs path without the `/docs/` prefix, e.g. `sdk/getting-started`. */
export function useDocsSlug() {
  const pathname = useLocation({ select: (location) => location.pathname })

  return pathname.replace(`${docsRoute}/`, "").replace(/\/$/, "")
}
