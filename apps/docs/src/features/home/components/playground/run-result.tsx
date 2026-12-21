import { ArrowUpRightIcon } from "lucide-react"

import { cn } from "../../../../lib/cn.ts"
import type { RunOutcome } from "../../model/playground-examples.ts"
import { ResultCard } from "./result-card.tsx"

/** The result of a run: the decoded answer, the typed error with its docs link, or a prompt to press Run. */
export function RunResult({
  outcome,
  running,
  input
}: {
  readonly outcome: RunOutcome | undefined
  readonly running: boolean
  readonly input: string
}) {
  return (
    <div
      aria-live="polite"
      className={cn(
        "ens-result relative min-h-48 rounded-lg border border-(--ek-line) bg-fd-card/40 p-5",
        running && "animate-pulse"
      )}
    >
      {outcome?.ok ? <ResultCard view={outcome.view} /> : outcome ?
        (
          <div className="flex flex-col gap-2">
            <p className="font-mono text-[11px] tracking-[0.08em] text-ek-fail">
              {outcome.code}
            </p>
            <p className="text-base text-fd-foreground">{outcome.title}</p>
            <p className="text-sm leading-relaxed text-fd-muted-foreground">
              {outcome.message}
            </p>
            {outcome.docs ?
              (
                <a
                  href={outcome.docs}
                  className="inline-flex w-fit items-center gap-1 pt-1 font-mono text-[11px] text-fd-foreground/80 underline decoration-(--ek-line-strong) underline-offset-4 hover:decoration-fd-foreground"
                >
                  {outcome.code} reference
                  <ArrowUpRightIcon aria-hidden="true" className="size-3" />
                </a>
              ) :
              null}
          </div>
        ) :
        (
          <div className="flex h-full min-h-38 flex-col items-center justify-center gap-2 text-center">
            <p className="text-sm text-fd-foreground">
              {running
                ? "Reading from mainnet…"
                : `Press Run to read ${input.trim() || "a name"} from mainnet.`}
            </p>
            <p className="font-mono text-[11px] text-fd-muted-foreground">
              Real calls, a public RPC, no wallet.
            </p>
          </div>
        )}
    </div>
  )
}
