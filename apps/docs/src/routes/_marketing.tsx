import { createFileRoute, Outlet, useLocation } from "@tanstack/react-router"

import { RevealObserver } from "../components/marketing/reveal.tsx"
import { MarketingFooter } from "../features/shell/components/footer.tsx"
import { MarketingNav } from "../features/shell/components/nav.tsx"
import { InSiteFrame } from "../features/shell/model/site-frame.ts"

export const Route = createFileRoute("/_marketing")({
  component: MarketingLayout
})

function MarketingLayout() {
  const pathname = useLocation({ select: (location) => location.pathname })

  return (
    <div className="flex min-h-screen flex-col bg-fd-background">
      <MarketingNav />
      <main className="flex-1">
        <InSiteFrame value={true}>
          <Outlet />
        </InSiteFrame>
      </main>
      <MarketingFooter />
      <RevealObserver key={pathname} />
    </div>
  )
}
