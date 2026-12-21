import { createFileRoute } from "@tanstack/react-router"

import { llmsIndex } from "../features/agents/model/llms-index.ts"
import { textHeaders } from "../lib/agent-headers.ts"
import { countAgentRead } from "../lib/analytics/agent.ts"

/** The llms.txt index: what ensforge is, its pages, and every docs page. */
export const Route = createFileRoute("/llms.txt")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        await countAgentRead(request, "llms")

        return new Response(llmsIndex(), { headers: textHeaders })
      }
    }
  }
})
