import { CX, plateY, toScreen } from "./geometry.ts"
import { plates } from "./plates.tsx"
import { type Note, steps } from "./steps.ts"

function Annotation({ note, plateTop }: { readonly note: Note; readonly plateTop: number }) {
  const [px, py] = toScreen(note.at, plateTop)
  const lines = note.label.split("\n")

  const ly = py - 64
  const lx = note.side === "left" ? 40 : 600
  const elbowX = note.side === "left" ? lx + 108 : lx - 108
  const textX = note.side === "left" ? lx + 10 : lx - 10

  return (
    <g className="ek-note">
      <path
        className="ek-note-line"
        fill="none"
        pathLength={1}
        d={`M${elbowX} ${ly - 4}L${px} ${ly + 26}V${py}`}
      />
      <circle className="ek-note-dot" cx={lx} cy={ly - 8} r={3} />
      <text
        className="ek-note-text font-mono text-[12px] tracking-[0.08em] uppercase"
        x={textX}
        y={ly - 4}
        textAnchor={note.side === "left" ? "start" : "end"}
      >
        {lines.map((line, index) => (
          <tspan key={line} x={textX} dy={index === 0 ? 0 : 15}>
            {line}
          </tspan>
        ))}
      </text>
    </g>
  )
}

export function StackVisual({ state, active }: { readonly state: number; readonly active: number }) {
  return (
    <svg viewBox="20 10 600 700" className="h-full w-full" aria-hidden="true">
      {plates
        .map((Plate, index) => ({ Plate, index }))
        .toReversed()
        .map(({ Plate, index }) => (
          <g
            key={steps[index]?.id}
            className="ek-plate"
            data-state={active === 0 ? "rest" : active - 1 === index ? "active" : "idle"}
            transform={`translate(${CX} ${plateY(index, state).toFixed(2)})`}
          >
            <Plate />
          </g>
        ))}
      {active > 0
        ? steps[active - 1]?.notes.map((note) => (
          <Annotation
            key={`${active}-${note.label}`}
            note={note}
            plateTop={plateY(active - 1, active)}
          />
        ))
        : null}
    </svg>
  )
}
