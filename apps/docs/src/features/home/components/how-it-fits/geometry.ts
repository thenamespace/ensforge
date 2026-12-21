import { steps } from "./steps.ts"

// The isometric stack's geometry, in SVG units.
export const STATES = steps.length + 1 // intro, then one state per step
export const SIZE = 230
export const THICK = 12
export const COS = 0.866
export const SIN = 0.5
export const CX = 320
const FOCUS_Y = 245
const GAP_TIGHT = 26
const GAP_WIDE = 150
export const PLANE = `matrix(${COS} ${SIN} ${-COS} ${SIN} 0 0)`

export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value))

export const smooth = (edge0: number, edge1: number, x: number) => {
  const t = clamp((x - edge0) / (edge1 - edge0))

  return t * t * (3 - 2 * t)
}

/** Top-corner y of plate `index` for a continuous scroll state (0 = intro, k = step k). */
export function plateY(index: number, state: number) {
  const spread = clamp(state)
  const focus = (steps.length - 1) / 2 + (state - 1 - (steps.length - 1) / 2) * spread
  const d = index - focus
  const wide = Math.sign(d) * Math.min(Math.abs(d), 1) * (GAP_WIDE - GAP_TIGHT) * spread

  return FOCUS_Y + d * GAP_TIGHT + wide
}

export const toScreen = ([u, v]: readonly [number, number], y: number) =>
  [CX + (u - v) * COS, y + (u + v) * SIN] as const
