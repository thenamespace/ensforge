import { useEffect, useRef, useState } from "react"

import { ButtonLink } from "../../../../components/marketing/button.tsx"
import { useSectionView } from "../../../../components/marketing/hooks.ts"
import { Container, Heading, Lede } from "../../../../components/marketing/section.tsx"
import { track } from "../../../../lib/analytics/client.ts"
import { cn } from "../../../../lib/cn.ts"
import { clamp, smooth, STATES } from "./geometry.ts"
import { StackVisual } from "./stack-visual.tsx"
import { type Step, steps } from "./steps.ts"

/**
 * "How ensforge fits in", after Effect Kit's layer stack: four isometric plates, from your
 * app down to ENS on Ethereum. Scrolling pins the section; each step lifts its plate out of the
 * stack, draws its annotations and expands its text in the step list.
 */

const ROW = 36
const EDGE = 56

/** Where a step sits in the list: collected at the top, centred while current, or waiting below. */
function stepTop(index: number, active: number) {
  const current = active - 1

  if (index === current) return "calc(50% - 4.5rem)"
  if (index < current) return `${EDGE + index * ROW}px`

  const waiting = steps.length - 1 - index

  return `calc(100% - ${EDGE + (waiting + 1) * ROW}px)`
}

function StepItem({
  step,
  index,
  active
}: {
  readonly step: Step
  readonly index: number
  readonly active: number
}) {
  const current = active - 1 === index

  return (
    <div
      className="absolute inset-x-0 ps-10 transition-[top] duration-700 ease-out-expo"
      style={{ top: stepTop(index, active) }}
    >
      <span
        aria-hidden="true"
        className={cn(
          "absolute top-[0.2em] -left-[7px] grid size-[15px] place-items-center rounded-full border bg-fd-background transition-colors",
          current ? "border-(--step) text-(--step)" : "border-(--ek-line-strong)"
        )}
      >
        <span
          className={cn(
            "size-[7px] rounded-full",
            current ? "animate-ek-pulse bg-(--step)" : "bg-fd-muted-foreground/50"
          )}
        />
      </span>
      <p className="font-mono text-[13px] tracking-[0.08em] uppercase">
        <span className="text-fd-muted-foreground/70 tabular-nums">0{index + 1}</span>{" "}
        <span className={current ? "text-fd-foreground" : "text-fd-muted-foreground"}>
          {step.label}
        </span>
      </p>
      {current ?
        (
          <div
            key={step.id}
            className="flex animate-ek-rise flex-col gap-3 pt-3 [animation-delay:120ms]"
          >
            <h3 className="text-4xl font-light tracking-[-0.03em] text-fd-foreground md:text-5xl">
              {step.title}
            </h3>
            <p className="max-w-[40ch] text-lg leading-relaxed text-fd-muted-foreground">
              {step.body}
            </p>
            {index === steps.length - 1 ?
              (
                <div className="pt-3">
                  <ButtonLink
                    to="/docs/$"
                    params={{ _splat: "sdk" }}
                    variant="ghost"
                    label="Why ensforge"
                    location="section"
                    cta="how_it_fits_why"
                  />
                </div>
              ) :
              null}
          </div>
        ) :
        null}
    </div>
  )
}

function Intro({ className }: { readonly className?: string }) {
  return (
    <div className={cn("flex flex-col gap-5", className)}>
      <Heading>How ensforge fits in.</Heading>
      <Lede>
        It sits between your code and ENS on Ethereum: one client on viem, actions that know how ENS works, and every
        name answered the same way.
      </Lede>
    </div>
  )
}

export function HowItFits() {
  const section = useRef<HTMLElement>(null)
  const [state, setState] = useState(0)
  const active = Math.round(state)
  const reached = useRef(new Set<string>())
  useSectionView(section, "how_it_fits")

  // Each step counts once per page view, however often the reader scrolls back over it.
  useEffect(() => {
    const step = steps[active - 1]
    if (!step || reached.current.has(step.id)) return

    reached.current.add(step.id)
    track("how_it_fits_step_reached", { step_id: step.id, index: active - 1 })
  }, [active])

  useEffect(() => {
    let frame = 0

    const update = () => {
      frame = 0

      const element = section.current
      if (!element) return

      const rect = element.getBoundingClientRect()
      const travel = rect.height - window.innerHeight
      const progress = clamp(-rect.top / Math.max(travel, 1))

      // Overshoot slightly so the last step settles before the pinned section scrolls away, and
      // ease within each step so plates snap between states instead of tracking the scroll 1:1.
      const raw = progress * (STATES - 1) * 1.08
      const whole = Math.min(Math.floor(raw), STATES - 1)
      const eased = whole + smooth(0.3, 0.75, raw - whole)

      setState(Math.min(eased, STATES - 1))
    }

    // Coalesce scroll and resize events into at most one update per animation frame.
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update)
    }

    update()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll)

    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
    }
  }, [])

  const current = active > 0 ? steps[active - 1] : undefined

  // The rail's bright head rests on the current step's marker and drifts with the scroll
  // between steps, so it follows the reader without running past the step being read.
  const fill = active === 0
    ? `calc((50% - 4rem) * ${Math.min(state * 2, 1).toFixed(3)})`
    : `calc(50% - 4rem + ${((state - active) * 28).toFixed(2)}%)`

  return (
    <section
      ref={section}
      id="how_it_fits"
      data-section=""
      aria-label="How ensforge fits into an app"
      className={cn("relative border-t border-(--ek-line)", `ek-step-${Math.max(active - 1, 0)}`)}
      style={{ height: `${STATES * 90}svh` }}
    >
      <div className="sticky top-15 h-[calc(100svh-3.75rem)] overflow-hidden">
        <Container className="grid h-full max-w-[1400px] grid-rows-[minmax(0,1.1fr)_auto] lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)] lg:grid-rows-1">
          <div className="relative order-2 py-8 lg:order-1 lg:h-full lg:py-0">
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 hidden w-px bg-(--ek-line) lg:block"
            >
              <span className="ek-rail-fill absolute inset-x-0 top-0" style={{ height: fill }} />
            </span>
            <div className="relative hidden h-full lg:block">
              <Intro
                className={cn(
                  "absolute inset-x-0 top-[calc(50%-10rem)] ps-10 transition-[opacity,translate] duration-500 ease-out-expo",
                  active === 0 ? "opacity-100" : "pointer-events-none -translate-y-4 opacity-0"
                )}
              />
              {steps.map((step, index) => <StepItem key={step.id} step={step} index={index} active={active} />)}
            </div>
            <div className="flex flex-col gap-3 lg:hidden" aria-live="polite">
              {current ?
                (
                  <>
                    <p className="font-mono text-xs tracking-[0.08em] text-(--step) uppercase">
                      0{active} {current.label}
                    </p>
                    <h3 className="text-3xl font-light tracking-[-0.03em]">{current.title}</h3>
                    <p className="leading-relaxed text-fd-muted-foreground">{current.body}</p>
                  </>
                ) :
                <Intro />}
            </div>
          </div>
          <div className="ek-dotted relative order-1 flex min-h-0 items-center justify-center border-(--ek-line) lg:order-2 lg:border-s">
            <StackVisual state={state} active={active} />
          </div>
        </Container>
      </div>
    </section>
  )
}
