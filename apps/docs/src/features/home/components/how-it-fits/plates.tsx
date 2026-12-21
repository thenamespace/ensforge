import type { ReactNode } from "react"

import { EnsforgeLogo } from "../../../../components/logos/logos.tsx"
import { cn } from "../../../../lib/cn.ts"
import { COS, PLANE, SIN, SIZE, THICK } from "./geometry.ts"

function Slab({ children }: { readonly children?: ReactNode }) {
  const right = [SIZE * COS, SIZE * SIN] as const
  const bottom = [0, SIZE] as const
  const left = [-SIZE * COS, SIZE * SIN] as const

  return (
    <>
      <path
        className="ek-plate-side"
        d={`M${left[0]} ${left[1]}L${bottom[0]} ${bottom[1]}L${right[0]} ${right[1]}v${THICK}L${bottom[0]} ${
          bottom[1] + THICK
        }L${left[0]} ${left[1] + THICK}z`}
      />
      <path
        className="ek-plate-edge"
        fill="none"
        d={`M${left[0]} ${left[1]}L${bottom[0]} ${bottom[1]}L${right[0]} ${right[1]}M${bottom[0]} ${
          bottom[1]
        }v${THICK}`}
      />
      <g transform={PLANE}>
        <rect className="ek-plate-top" width={SIZE} height={SIZE} />
        <g>{children}</g>
      </g>
    </>
  )
}

const engrave = "ek-engrave font-mono text-[8px] tracking-[0.12em] uppercase"

/** Your app: a profile screen, the thing most ENS reads end up drawing. */
function AppPlate() {
  return (
    <Slab>
      <rect className="ek-line" x={10} y={10} width={210} height={210} fill="none" />
      <text className={engrave} x={18} y={26}>
        your app
      </text>
      <rect className="ek-line" x={18} y={36} width={194} height={176} fill="none" />
      <circle className="ek-fill" cx={56} cy={80} r={24} />
      <circle className="ek-mark" cx={56} cy={80} r={8} />
      <rect className="ek-fill-strong" x={92} y={66} width={84} height={9} />
      <rect className="ek-fill" x={92} y={82} width={108} height={7} />
      {[0, 1, 2].map((index) => (
        <rect
          key={index}
          className="ek-line"
          x={30 + index * 60}
          y={122}
          width={52}
          height={16}
          rx={8}
          fill="none"
        />
      ))}
      {[156, 168, 180, 192].map((y, index) => <path key={y} className="ek-line" d={`M30 ${y}h${170 - index * 28}`} />)}
    </Slab>
  )
}

/** The client: the anvil on a socket, viem's transport wired in from the sides. */
function ClientPlate() {
  const pins = Array.from({ length: 9 }, (_, index) => 62 + index * 13)

  return (
    <Slab>
      <rect className="ek-line" x={12} y={12} width={206} height={206} fill="none" />
      <text className={engrave} x={20} y={28}>
        ensforge client
      </text>
      {pins.map((p) => <path key={p} className="ek-line" d={`M${p} 46v10M${p} 174v10M46 ${p}h10M174 ${p}h10`} />)}
      <rect className="ek-fill" x={60} y={60} width={110} height={110} />
      <rect className="ek-line" x={66} y={66} width={98} height={98} fill="none" />
      <EnsforgeLogo x={89} y={89} width={52} height={52} className="ek-mark" />
      <text className={engrave} x={20} y={208}>
        viem · public + wallet
      </text>
    </Slab>
  )
}

/** Actions: rows of reads, and a write drawn as a plan of steps. */
function ActionsPlate() {
  const rows = [
    { y: 16, label: "record.get" },
    { y: 70, label: "name.get" }
  ]

  return (
    <Slab>
      {rows.map(({ y, label }) => (
        <g key={y}>
          <path className="ek-fill" d={`M30 ${y}H216V${y + 44}H30L14 ${y + 22}Z`} />
          <circle className="ek-line" cx={34} cy={y + 22} r={5} fill="none" />
          <text className={engrave} x={52} y={y + 26}>
            {label}
          </text>
          <path className="ek-line" d={`M150 ${y + 16}h50M150 ${y + 24}h36M150 ${y + 32}h44`} />
        </g>
      ))}
      <path className="ek-line" fill="none" d="M30 128H216V214H30L14 171Z" />
      <text className={engrave} x={52} y={146}>
        plan
      </text>
      {[0, 1, 2].map((index) => (
        <g key={index}>
          <rect
            className={index === 0 ? "ek-fill-strong" : "ek-line"}
            fill={index === 0 ? undefined : "none"}
            x={52 + index * 52}
            y={160}
            width={38}
            height={30}
          />
          {index < 2 ? <path className="ek-line" d={`M${90 + index * 52} 175h14`} /> : null}
        </g>
      ))}
    </Slab>
  )
}

/** ENS on Ethereum: two registries, the resolvers behind them and the off-chain gateways. */
function EnsPlate() {
  const crosses = []
  for (let row = 0; row < 4; row++) {
    for (let col = 0; col < 4; col++) crosses.push([30 + col * 26, 140 + row * 20] as const)
  }

  const heights = [6, 2, 4, 2, 8, 3, 2, 5, 2, 7, 3, 2, 4, 6, 2, 3, 5]
  let offset = 22
  const bars = heights.map((height, index) => {
    const bar = { y: offset, height, wide: index % 3 === 0 }
    offset += height + 3

    return bar
  })

  return (
    <Slab>
      <rect className="ek-line" x={12} y={12} width={206} height={206} fill="none" />
      <text className={engrave} x={20} y={30}>
        ens · ethereum
      </text>
      {["v1", "v2"].map((label, index) => (
        <g key={label}>
          <rect className="ek-fill" x={20 + index * 60} y={44} width={50} height={50} />
          <text className={cn(engrave, "ek-mark")} x={34 + index * 60} y={73}>
            {label}
          </text>
        </g>
      ))}
      <path className="ek-line" d="M45 94V112H105V94M75 112V124" />
      {crosses.map(([x, y]) => <path key={`${x}-${y}`} className="ek-line" d={`M${x - 4} ${y}h8M${x} ${y - 4}v8`} />)}
      {bars.map((bar) => (
        <rect
          key={bar.y}
          className="ek-fill-strong"
          x={150}
          y={bar.y}
          width={bar.wide ? 56 : 40}
          height={bar.height}
        />
      ))}
    </Slab>
  )
}

/** The plates from the top of the stack down, one per step. */
export const plates = [AppPlate, ClientPlate, ActionsPlate, EnsPlate]
