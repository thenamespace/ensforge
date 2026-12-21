import { CopyButton } from "../../../../components/marketing/copy-button.tsx"
import { track } from "../../../../lib/analytics/client.ts"
import type { RunOutcome } from "../../model/playground-examples.ts"
import type { SnippetId } from "../../model/snippets.ts"
import { JsonView } from "./json-view.tsx"

const describeRun = (outcome: RunOutcome | undefined) => {
  if (!outcome) return undefined
  if (!outcome.ok) return `${outcome.code} · ${Math.round(outcome.ms)} ms`
  if (outcome.cached) return "cached · 0 requests"

  return `${outcome.requests} RPC request${outcome.requests === 1 ? "" : "s"} · ${Math.round(outcome.ms)} ms`
}

/** The example's code with the reader's input, and the raw response of the last run. */
export function CodePanel({
  snippetId,
  plainCode,
  highlighted,
  outcome,
  running
}: {
  readonly snippetId: SnippetId
  readonly plainCode: string
  readonly highlighted: string | undefined
  readonly outcome: RunOutcome | undefined
  readonly running: boolean
}) {
  return (
    <div className="flex min-w-0 flex-col border-t border-(--ek-line) lg:border-t-0">
      <div className="flex items-center justify-between border-b border-(--ek-line) ps-4 pe-2 sm:ps-6">
        <p className="py-2.5 font-mono text-[11px] tracking-[0.12em] text-fd-muted-foreground uppercase">
          Code
        </p>
        <CopyButton
          text={plainCode}
          surface="playground"
          onCopied={() =>
            track("code_copied", {
              snippet_id: snippetId,
              surface: "playground",
              lines: plainCode.split("\n").length
            })}
        />
      </div>
      <div className="ek-code overflow-x-auto py-4 font-mono text-[12.5px]">
        {highlighted ?
          (
            // Shiki output from our server for the static snippets; the swapped input is escaped.
            // oxlint-disable-next-line react/no-danger
            <div dangerouslySetInnerHTML={{ __html: highlighted }} />
          ) :
          <pre className="px-5 leading-[1.7] text-fd-muted-foreground">{plainCode}</pre>}
      </div>
      <div className="flex items-center justify-between border-y border-(--ek-line) px-4 sm:px-6">
        <p className="py-2.5 font-mono text-[11px] tracking-[0.12em] text-fd-muted-foreground uppercase">
          Output
        </p>
        <p className="font-mono text-[11px] text-fd-muted-foreground">
          {running ? "running…" : (describeRun(outcome) ?? "not run yet")}
        </p>
      </div>
      <div className="max-h-96 min-h-40 flex-1 overflow-auto px-4 py-4 sm:px-6">
        {outcome ?
          <JsonView value={outcome.json} /> :
          (
            <p className="font-mono text-[12.5px] text-fd-muted-foreground/70">
              {"// The response appears here, bigints as strings."}
            </p>
          )}
      </div>
    </div>
  )
}
