import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react"

import { PlayIcon } from "lucide-react"

import { useInView } from "../../../../components/marketing/hooks.ts"
import { track } from "../../../../lib/analytics/client.ts"
import { cn } from "../../../../lib/cn.ts"
import type { HighlightedSnippets } from "../../model/highlight.ts"
import { snippets } from "../../model/snippets.ts"

import type * as ClientModule from "../../model/playground-client.ts"
import {
  type Chain,
  chainLabels,
  type Example,
  examples,
  type RunOutcome,
  snippetInput
} from "../../model/playground-examples.ts"
import { CodePanel } from "./code-panel.tsx"
import { type FlowState, RequestFlow } from "./request-flow.tsx"
import { RunResult } from "./run-result.tsx"

type Client = typeof ClientModule

const focusRing = "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ek-accent"

interface TabState {
  readonly input: string
  readonly chain: Chain
  readonly flow: FlowState
  readonly outcome: RunOutcome | undefined
}

const initialTab = (example: Example): TabState => ({
  input: example.presets[0]?.value ?? "",
  chain: "eth",
  flow: "idle",
  outcome: undefined
})

const escapeHtml = (text: string) =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;")

/** The snippet as written, with its sample input swapped for the reader's. */
function personalize(example: Example, chain: Chain, input: string, html: string | undefined) {
  const id = example.snippets[chain] ?? example.snippets.eth
  const sample = snippetInput[example.input]
  const value = input.trim() || sample
  const code = snippets[id].code.replaceAll(`"${sample}"`, JSON.stringify(value))
  const literal = escapeHtml(JSON.stringify(value))
  const highlighted = html
    ?.replaceAll(`"${sample}"`, literal)
    .replaceAll(`&quot;${sample}&quot;`, literal)
    .replaceAll(`&#x22;${sample}&#x22;`, literal)

  return { id, code, highlighted }
}

/** The same run, short enough to sit on one line under the flow's result tile. */
const summarizeRun = (outcome: RunOutcome | undefined) => {
  if (!outcome) return undefined
  if (!outcome.ok) return `failed · ${Math.round(outcome.ms)} ms`
  if (outcome.cached) return "cached"

  return `${Math.round(outcome.ms)} ms · ${outcome.requests} req`
}

/**
 * Real reads of `@ensforge/sdk` against Ethereum mainnet, in the browser. The SDK loads when
 * the playground first scrolls near the screen; until then (and on the server) it renders idle.
 */
export function Playground({ code }: { readonly code: HighlightedSnippets }) {
  const base = useId()
  const root = useRef<HTMLElement>(null)
  const near = useInView(root, { rootMargin: "400px", once: true })
  const client = useRef<Promise<Client> | undefined>(undefined)
  const tabs = useRef<Array<HTMLButtonElement | null>>([])

  const [active, setActive] = useState(0)
  const [state, setState] = useState<Record<string, TabState>>(() =>
    Object.fromEntries(examples.map((example) => [example.id, initialTab(example)]))
  )

  const example = examples[active] ?? examples[0]

  useEffect(() => {
    if (near) client.current ??= import("../../model/playground-client.ts")
  }, [near])

  if (!example) return null

  const tab = state[example.id] ?? initialTab(example)
  const running = tab.flow === "running"
  const {
    id: snippetId,
    code: plainCode,
    highlighted
  } = personalize(
    example,
    tab.chain,
    tab.input,
    code[example.snippets[tab.chain] ?? example.snippets.eth]
  )

  const update = (id: string, patch: Partial<TabState>) =>
    setState((current) => {
      const previous = current[id]

      return previous ? { ...current, [id]: { ...previous, ...patch } } : current
    })

  const runExample = async () => {
    if (running || !tab.input.trim()) return

    const { id } = example
    const input = example.presets.some((preset) => preset.value === tab.input) ? "preset" : "typed"
    update(id, { flow: "running" })
    client.current ??= import("../../model/playground-client.ts")

    try {
      const { run } = await client.current
      const outcome = await run(id, tab.input, tab.chain)
      update(id, { flow: outcome.ok ? "done" : "failed", outcome })
      track("playground_run_completed", {
        example_id: id,
        ok: outcome.ok,
        cached: outcome.ok && outcome.cached,
        ms: Math.round(outcome.ms),
        chain: tab.chain,
        input,
        ...(outcome.ok ? {} : { error_code: outcome.code })
      })
    } catch {
      // Only the chunk itself can fail here (offline, a new deploy): reads report their own errors.
      client.current = undefined
      track("playground_run_completed", {
        example_id: id,
        ok: false,
        cached: false,
        ms: 0,
        chain: tab.chain,
        input,
        error_code: "PLAYGROUND_UNAVAILABLE"
      })
      update(id, {
        flow: "failed",
        outcome: {
          ok: false,
          code: "PLAYGROUND_UNAVAILABLE",
          title: "The playground did not load",
          message: "Check your connection and press Run again.",
          docs: undefined,
          json: null,
          ms: 0
        }
      })
    }
  }

  const select = (index: number) => {
    setActive(index)
    tabs.current[index]?.focus()
  }

  const onTabKey = (event: KeyboardEvent) => {
    const moves: Record<string, number> = {
      ArrowRight: active + 1,
      ArrowLeft: active - 1,
      Home: 0,
      End: examples.length - 1
    }
    const move = moves[event.key]
    if (move === undefined) return

    event.preventDefault()
    select((move + examples.length) % examples.length)
  }

  const panelId = `${base}-panel`
  const inputId = `${base}-input`
  const outcome = tab.outcome

  return (
    <section ref={root} aria-label="ensforge playground" className="relative">
      <div className="border border-(--ek-line-strong) bg-fd-background">
        <div
          role="tablist"
          aria-label="Examples"
          className="flex overflow-x-auto border-b border-(--ek-line) [scrollbar-width:none] sm:grid sm:grid-cols-5 sm:overflow-visible"
        >
          {examples.map((entry, index) => (
            <button
              key={entry.id}
              ref={(element) => {
                tabs.current[index] = element
              }}
              type="button"
              role="tab"
              id={`${base}-tab-${entry.id}`}
              aria-selected={index === active}
              aria-controls={panelId}
              tabIndex={index === active ? 0 : -1}
              onClick={() => setActive(index)}
              onKeyDown={onTabKey}
              className={cn(
                "relative min-h-13 shrink-0 px-4 py-2.5 font-mono whitespace-nowrap sm:px-3 text-[13px] transition-colors",
                focusRing,
                index === active
                  ? "bg-zinc-900 text-fd-foreground after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-ek-accent"
                  : "text-fd-foreground/70 hover:bg-zinc-900/50 hover:text-fd-foreground"
              )}
            >
              {entry.label}
            </button>
          ))}
        </div>

        <div
          role="tabpanel"
          id={panelId}
          aria-labelledby={`${base}-tab-${example.id}`}
          className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]"
        >
          <div className="flex min-w-0 flex-col gap-6 p-4 sm:p-6 lg:border-e lg:border-(--ek-line)">
            <div className="flex flex-col gap-1.5">
              <p className="font-mono text-[15px] font-semibold text-fd-foreground">
                {example.api}
              </p>
              <p className="text-sm leading-snug text-pretty text-fd-muted-foreground">
                {example.description}
              </p>
            </div>

            <form
              className="flex flex-col gap-3"
              onSubmit={(event) => {
                event.preventDefault()
                void runExample()
              }}
            >
              <label
                htmlFor={inputId}
                className="font-mono text-[11px] tracking-[0.12em] text-fd-muted-foreground uppercase"
              >
                {example.input === "name" ? "ENS name" : "Address"}
              </label>
              <div className="flex gap-2">
                <input
                  id={inputId}
                  value={tab.input}
                  onChange={(event) => update(example.id, { input: event.target.value })}
                  spellCheck={false}
                  autoComplete="off"
                  autoCapitalize="off"
                  placeholder={example.input === "name" ? "nick.eth" : "0x…"}
                  className="h-11 min-w-0 flex-1 rounded-md border border-(--ek-line-strong) bg-fd-card/60 px-3 font-mono text-sm text-fd-foreground transition-colors outline-none placeholder:text-fd-muted-foreground/60 focus:border-ek-accent"
                />
                <button
                  type="submit"
                  disabled={running || !tab.input.trim()}
                  className={cn(
                    "inline-flex h-11 shrink-0 items-center gap-2 rounded-md bg-ek-accent px-4 text-sm font-medium text-ek-accent-ink transition-[opacity,filter] hover:brightness-110 disabled:opacity-60",
                    "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ek-accent"
                  )}
                >
                  <PlayIcon aria-hidden="true" className="size-3.5 fill-current" />
                  {running ? "Running" : "Run"}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {example.presets.map((preset) => (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => update(example.id, { input: preset.value })}
                    aria-pressed={tab.input === preset.value}
                    className={cn(
                      "rounded-full border px-2.5 py-1 font-mono text-[11px] transition-colors",
                      focusRing,
                      tab.input === preset.value
                        ? "border-ek-accent/60 bg-ek-accent/10 text-fd-foreground"
                        : "border-(--ek-line-strong) text-fd-muted-foreground hover:text-fd-foreground"
                    )}
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
              {example.chains ?
                (
                  <fieldset className="flex flex-wrap items-center gap-3 pt-1">
                    <legend className="float-left font-mono text-[11px] tracking-[0.12em] text-fd-muted-foreground uppercase">
                      Chain
                    </legend>
                    <div className="flex rounded-lg border border-(--ek-line) bg-zinc-900/60 p-1">
                      {example.chains.map((chain) => (
                        <button
                          key={chain}
                          type="button"
                          aria-pressed={tab.chain === chain}
                          onClick={() => update(example.id, { chain })}
                          className={cn(
                            "min-h-8 rounded-md px-3 font-mono text-[12px] transition-colors",
                            focusRing,
                            tab.chain === chain
                              ? "bg-zinc-700/80 text-fd-foreground"
                              : "text-fd-muted-foreground hover:text-fd-foreground"
                          )}
                        >
                          {chainLabels[chain]}
                        </button>
                      ))}
                    </div>
                  </fieldset>
                ) :
                null}
            </form>

            <RequestFlow state={tab.flow} api={example.api} summary={summarizeRun(outcome)} />

            <RunResult outcome={outcome} running={running} input={tab.input} />
          </div>

          <CodePanel
            snippetId={snippetId}
            plainCode={plainCode}
            highlighted={highlighted}
            outcome={outcome}
            running={running}
          />
        </div>
      </div>
      <p className="pt-4 text-center font-mono text-[11px] tracking-[0.08em] text-fd-muted-foreground">
        Reads Ethereum mainnet through rpc.namespace.ninja · results cached for this visit
      </p>
    </section>
  )
}
