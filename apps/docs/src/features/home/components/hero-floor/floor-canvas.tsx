import { useEffect, useRef } from "react"

import { cn } from "../../../../lib/cn.ts"

import { floorNames } from "../../model/floor-names.ts"
import { CELL, type FloorLayout, PLANE, toPlane, toScreen } from "./layout.ts"
import { AVATAR_MAX_RADIUS, type Cell, drawPlate, type Plate, SPAN } from "./plate.ts"

/**
 * The hero floor: an isometric grid with ENS names on flat plates. Each plate fills a row of grid
 * cells. It lifts out of the floor, types its name, pops in its avatar, types the address the
 * name resolves to, settles an accent edge, holds, and sinks away; a new name then rises in
 * another free spot. Plates never touch, so the floor never clumps. The grid is drawn once on its own canvas and the
 * plates on another, in one animation loop paused when offscreen, so a frame repaints only the plates; a still set of
 * written plates under reduced motion.
 */

const accentVars = ["--ens-blue", "--ens-sky", "--ens-contracts", "--ens-react", "--ens-testing"]

/**
 * Hand-picked spots for plates, as fractions of the hero's width and height: a loose ring round
 * the headline, a little uneven so it does not look mirrored. Each snaps to the nearest grid cell.
 */
const desktopAnchors: ReadonlyArray<readonly [x: number, y: number]> = [
  [0.115, 0.18],
  [0.33, 0.18],
  [0.67, 0.18],
  [0.885, 0.18],
  [0.115, 0.4],
  [0.115, 0.62],
  [0.115, 0.84],
  [0.88, 0.38],
  [0.87, 0.58],
  [0.885, 0.81],
  [0.3, 0.86],
  [0.5, 0.89],
  [0.7, 0.86]
]
/** Phones: two above the text and two below. */
const phoneAnchors: ReadonlyArray<readonly [x: number, y: number]> = [
  [0.4, 0.12],
  [0.6, 0.27],
  [0.4, 0.75],
  [0.6, 0.9]
]

export function FloorCanvas({
  layout,
  className
}: {
  readonly layout: FloorLayout
  readonly className?: string
}) {
  const gridCanvas = useRef<HTMLCanvasElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const grid = gridCanvas.current?.getContext("2d")
    const element = canvas.current
    const context = element?.getContext("2d")
    if (!element || !context || !grid) return undefined

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches
    const { width, height, clear, compact } = layout
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    for (const target of [element, grid.canvas]) {
      target.width = Math.round(width * ratio)
      target.height = Math.round(height * ratio)
    }

    const style = getComputedStyle(element)
    const ink = style.color
    const font = style.fontFamily
    const accents = accentVars.map((name) => style.getPropertyValue(name).trim() || ink)
    const project = (u: number, v: number) => toScreen(width, height, u, v)

    // Each avatar is clipped to a circle once, at the largest size it is drawn, so frames draw a small sprite instead
    // of clipping and scaling the full image.
    const images = new Map<string, HTMLImageElement>()
    const avatars = new Map<string, HTMLCanvasElement>()
    const spriteSize = Math.ceil(AVATAR_MAX_RADIUS * 2 * ratio * 2)
    const toSprite = (avatar: string, image: HTMLImageElement) => {
      if (image.naturalWidth === 0) return

      const sprite = document.createElement("canvas")
      sprite.width = spriteSize
      sprite.height = spriteSize
      const paintSprite = sprite.getContext("2d")
      if (!paintSprite) return

      paintSprite.beginPath()
      paintSprite.arc(spriteSize / 2, spriteSize / 2, spriteSize / 2, 0, Math.PI * 2)
      paintSprite.clip()
      paintSprite.drawImage(image, 0, 0, spriteSize, spriteSize)
      avatars.set(avatar, sprite)
    }
    for (const { avatar } of floorNames) {
      if (!avatar || images.has(avatar)) continue

      const image = new Image()
      image.decoding = "async"
      image.src = avatar
      images.set(avatar, image)
    }
    const paint = { reduced, ink, font, avatars }

    // The grid lines, and the range of cells that covers the screen.
    const reach = Math.ceil((width / 2 / PLANE.ux + height / 2 / PLANE.uy) / 2 / CELL) + 1
    const lines: Array<readonly [number, number, number, number]> = []
    for (let k = -reach; k <= reach; k++) {
      const [ax, ay] = project(k * CELL, -reach * CELL)
      const [bx, by] = project(k * CELL, reach * CELL)
      const [cx, cy] = project(-reach * CELL, k * CELL)
      const [dx, dy] = project(reach * CELL, k * CELL)
      lines.push([ax, ay, bx, by], [cx, cy, dx, dy])
    }

    // A plate may sit where all its corners are on screen, clear of the headline, with no other
    // plate in its cells or the ring of cells around them.
    const plates: Array<Plate> = []
    /** Whether two plates' cells, with the ring of cells around them, overlap. */
    const touch = (a: Cell, b: Cell) => !(a.i > b.i + SPAN || a.i + SPAN < b.i || a.j > b.j + 1 || a.j + 1 < b.j)

    // A slot must have all its corners on screen and keep clear of the headline block.
    const clearOfText = ({ i, j }: Cell) => {
      const u = i * CELL
      const v = j * CELL
      const corners = [
        project(u, v),
        project(u + SPAN * CELL, v),
        project(u, v + CELL),
        project(u + SPAN * CELL, v + CELL),
        project(u + (SPAN * CELL) / 2, v + CELL / 2)
      ]
      const onScreen = corners.every(
        ([x, y]) => x > 12 && x < width - 12 && y > 76 && y < height - 16
      )
      const onHeadline = corners.some(
        ([x, y]) =>
          x > clear.left - 36 &&
          x < clear.right + 36 &&
          y > clear.top - 20 &&
          y < clear.bottom + 20
      )

      return onScreen && !onHeadline
    }

    // The curated slots, snapped to the grid cell whose plate centre is nearest the anchor.
    // Slots that would leave the screen, cover the text or touch an earlier slot are dropped.
    const slots: Array<Cell> = []
    for (const [fx, fy] of compact ? phoneAnchors : desktopAnchors) {
      const [u, v] = toPlane(width, height, fx * width, fy * height)
      const cell = {
        i: Math.round((u - (SPAN * CELL) / 2) / CELL),
        j: Math.round((v - CELL / 2) / CELL)
      }
      if (clearOfText(cell) && slots.every((slot) => !touch(slot, cell))) slots.push(cell)
    }

    // Quadrant of a slot around the hero's centre, so plates spread evenly round the text.
    const quadrant = ({ i, j }: Cell) => {
      const [x, y] = project(i * CELL + (SPAN * CELL) / 2, j * CELL + CELL / 2)
      return (x < width / 2 ? 0 : 1) + (y < height / 2 ? 0 : 2)
    }

    let used = 0
    const spawn = (time: number, random: () => number, age = 0): Plate | undefined => {
      const free = slots.filter((slot) => plates.every((plate) => !touch(plate, slot)))
      if (free.length === 0) return undefined

      // Prefer the quadrant with the fewest plates, so the floor never fills up on one side.
      const counts = [0, 0, 0, 0]
      for (const plate of plates) counts[quadrant(plate)] = (counts[quadrant(plate)] ?? 0) + 1
      const fewest = Math.min(...free.map((slot) => counts[quadrant(slot)] ?? 0))
      const choices = free.filter((slot) => (counts[quadrant(slot)] ?? 0) === fewest)
      const slot = choices[Math.floor(random() * choices.length)]
      const entry = floorNames[used++ % floorNames.length]
      if (!slot || !entry) return undefined

      return {
        ...slot,
        entry,
        accent: accents[Math.floor(random() * accents.length)] ?? ink,
        depth: 0.7 + random() * 0.3,
        born: time - age,
        life: 10_000 + random() * 4000
      }
    }

    // The canvas draws only after mount, so plain randomness cannot upset hydration.
    // Fewer plates than slots, so each new name rises somewhere else.
    const target = compact ? 3 : 9
    const start = performance.now()
    for (let index = 0; index < target; index++) {
      // Spread the first plates through their lives, so they do not all rise together.
      const plate = spawn(start, Math.random, reduced ? 5000 : Math.random() * 9000)
      if (plate) plates.push(plate)
    }
    let spawns: Array<number> = []

    grid.setTransform(ratio, 0, 0, ratio, 0, 0)
    grid.globalAlpha = 0.07
    grid.strokeStyle = ink
    grid.lineWidth = 1
    grid.beginPath()
    for (const [ax, ay, bx, by] of lines) {
      grid.moveTo(ax, ay)
      grid.lineTo(bx, by)
    }
    grid.stroke()

    const draw = (time: number) => {
      context.setTransform(1, 0, 0, 1, 0, 0)
      context.clearRect(0, 0, element.width, element.height)

      // Plates lie flat on the floor plane.
      context.setTransform(
        ratio * PLANE.ux,
        ratio * PLANE.uy,
        ratio * PLANE.vx,
        ratio * PLANE.vy,
        (ratio * width) / 2,
        (ratio * height) / 2
      )
      context.textBaseline = "alphabetic"
      for (const plate of plates) drawPlate(context, plate, time, paint)
      context.globalAlpha = 1
    }

    // Retire plates that have sunk, and raise new ones a moment later somewhere else.
    const update = (time: number) => {
      for (let index = plates.length - 1; index >= 0; index--) {
        const plate = plates[index]
        if (!plate || time - plate.born < plate.life) continue

        plates.splice(index, 1)
        spawns.push(time + 400 + Math.random() * 1600)
      }

      const due = spawns.filter((at) => at <= time)
      spawns = spawns.filter((at) => at > time)
      for (const _ of due) {
        const plate = spawn(time, Math.random)
        if (plate) plates.push(plate)
        else spawns.push(time + 1000)
      }
    }

    let frame = 0
    let visible = false
    let last = 0

    const tick = (time: number) => {
      frame = 0
      // About 30 frames a second is plenty for slow plates.
      if (time - last > 30) {
        last = time
        update(time)
        draw(time)
      }

      if (visible) frame = requestAnimationFrame(tick)
    }

    const view = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? false

      if (visible && !frame && !reduced) frame = requestAnimationFrame(tick)
      if (!visible && frame) {
        cancelAnimationFrame(frame)
        frame = 0
      }
    })

    const repaint = () => draw(performance.now())
    const loads = [...images].map(([avatar, image]) => {
      const onLoad = () => {
        toSprite(avatar, image)
        repaint()
      }
      if (image.complete) toSprite(avatar, image)
      else image.addEventListener("load", onLoad, { once: true })

      return () => image.removeEventListener("load", onLoad)
    })

    repaint()
    view.observe(element)

    return () => {
      cancelAnimationFrame(frame)
      view.disconnect()
      for (const stop of loads) stop()
    }
  }, [layout])

  return (
    <div
      aria-hidden="true"
      className={cn("ens-name-field pointer-events-none font-mono text-fd-foreground", className)}
    >
      <canvas ref={gridCanvas} className="absolute inset-0 size-full" />
      <canvas ref={canvas} className="absolute inset-0 size-full" />
    </div>
  )
}
