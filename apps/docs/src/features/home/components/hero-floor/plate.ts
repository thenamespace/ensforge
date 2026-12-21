import { SIN } from "../../../../components/marketing/iso.ts"

import type { FloorName } from "../../model/floor-names.ts"
import { CELL } from "./layout.ts"

/** A plate covers three cells along u and one along v. */
export const SPAN = 3
const RISE_MS = 650
const SINK_MS = 900
/** Typing speed for the name and the address, and the pauses around them. */
const NAME_CHAR_MS = 55
const ADDRESS_CHAR_MS = 28
const TYPE_DELAY_MS = 250
const POP_MS = 320

/** A grid cell: a plate's first cell along u, and its row along v. */
export interface Cell {
  readonly i: number
  readonly j: number
}

export interface Plate extends Cell {
  readonly entry: FloorName
  readonly accent: string
  /** How bright it sits, so some plates read nearer than others. */
  readonly depth: number
  readonly born: number
  /** Its whole life, rise to sink, between ten and fourteen seconds. */
  readonly life: number
}

/** What every plate is drawn with: the page's colours and font, and the loaded avatars. */
export interface PlatePaint {
  /** Under reduced motion every plate is drawn fully written and still. */
  readonly reduced: boolean
  readonly ink: string
  readonly font: string
  readonly images: ReadonlyMap<string, HTMLImageElement>
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))
const expoOut = (value: number) => (value >= 1 ? 1 : 1 - 2 ** (-10 * clamp(value)))
const easeIn = (value: number) => clamp(value) ** 2
/** A small overshoot, for the avatar popping in. */
const backOut = (value: number) => {
  const t = clamp(value) - 1

  return 1 + 2.4 * t ** 3 + 1.4 * t ** 2
}

/** When each step of a plate's life ends, in milliseconds after it was born. */
const timeline = (entry: FloorName) => {
  const name = TYPE_DELAY_MS + entry.name.length * NAME_CHAR_MS
  const pop = name + POP_MS
  const address = name + 180 + entry.address.length * ADDRESS_CHAR_MS

  return { name, pop, address, settle: address + 450 }
}

function drawAvatar(
  context: CanvasRenderingContext2D,
  image: HTMLImageElement | undefined,
  u: number,
  v: number,
  radius: number,
  alpha: number
) {
  if (!image?.complete || image.naturalWidth === 0) return false

  context.save()
  context.globalAlpha = alpha
  context.beginPath()
  context.arc(u, v, radius, 0, Math.PI * 2)
  context.clip()
  context.drawImage(image, u - radius, v - radius, radius * 2, radius * 2)
  context.restore()

  return true
}

/** One plate at `time`: rising, typing its name and address, holding, or sinking, on the floor plane. */
export function drawPlate(context: CanvasRenderingContext2D, plate: Plate, time: number, paint: PlatePaint) {
  const { reduced, ink, font, images } = paint
  const { entry } = plate
  // Under reduced motion every plate is drawn fully written and still.
  const age = reduced ? plate.life / 2 : time - plate.born
  const steps = timeline(entry)
  const rise = expoOut(age / RISE_MS)
  const sink = easeIn((age - (plate.life - SINK_MS)) / SINK_MS)
  const alpha = rise * (1 - sink) * plate.depth
  if (alpha <= 0) return

  // Lifting out of the floor and sinking back: a small drop down the screen, in plane units.
  const drop = ((1 - rise) * 14 + sink * 10) / (2 * SIN)
  const u = plate.i * CELL + drop + 4
  const v = plate.j * CELL + drop + 4
  const w = SPAN * CELL - 8
  const h = CELL - 8

  context.globalAlpha = alpha * 0.1
  context.fillStyle = plate.accent
  context.fillRect(u, v, w, h)
  context.globalAlpha = alpha * 0.4
  context.strokeStyle = plate.accent
  context.lineWidth = 0.8
  context.strokeRect(u, v, w, h)

  // The accent edge grows along the front once the name has resolved.
  const settled = expoOut((age - steps.address) / (steps.settle - steps.address))
  context.globalAlpha = alpha
  context.fillRect(u, v + h - 2, w * settled, 2)
  context.fillRect(u, v, 2.5, h)

  // The avatar pops in once the name is typed.
  const pop = backOut((age - steps.name) / POP_MS)
  const radius = 12 * pop
  const hasAvatar = Boolean(entry.avatar)
  if (
    radius > 0.5 &&
    !drawAvatar(context, entry.avatar ? images.get(entry.avatar) : undefined, u + 24, v + h / 2, radius, alpha)
  ) {
    context.globalAlpha = alpha
    context.beginPath()
    context.arc(u + 24, v + h / 2, 3 * pop, 0, Math.PI * 2)
    context.fill()
  }

  const left = u + (hasAvatar ? 44 : 36)
  const nameShown = Math.floor((age - TYPE_DELAY_MS) / NAME_CHAR_MS)
  const addressShown = Math.floor((age - steps.name - 180) / ADDRESS_CHAR_MS)
  const name = entry.name.slice(0, Math.max(0, nameShown))
  const address = entry.address.slice(0, Math.max(0, addressShown))

  context.globalAlpha = alpha * 0.95
  context.fillStyle = ink
  context.font = `500 12px ${font}`
  context.fillText(name, left, v + 25)

  context.globalAlpha = alpha * 0.75
  context.fillStyle = plate.accent
  context.font = `400 9.5px ${font}`
  context.fillText(address, left, v + 41)

  // A caret follows whichever line is typing and leaves once both are written.
  if (age > TYPE_DELAY_MS && age < steps.address + 200) {
    const onName = age < steps.name + 180
    context.font = onName ? `500 12px ${font}` : `400 9.5px ${font}`
    const x = left + context.measureText(onName ? name : address).width + 1.5
    const blink = Math.floor(age / 260) % 2 === 0 ? 1 : 0.35
    context.globalAlpha = alpha * blink
    context.fillStyle = plate.accent
    context.fillRect(x, onName ? v + 15 : v + 33, 1.5, onName ? 12 : 10)
  }
}
