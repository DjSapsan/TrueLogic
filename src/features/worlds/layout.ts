import type { Response } from '../../contract'

type Worlds = NonNullable<Response['worlds']>
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** The arrows worth drawing: not those that follow from the kind of logic. */
export function arrows({ frame, access }: Worlds): number[][] {
  if (frame === 's5') return []
  if (frame === 'k') return access
  const others = access.filter(([from, to]) => from !== to)
  if (frame === 't') return others
  const reaches = (list: number[][], from: number, to: number) => {
    const seen = new Set([from])
    for (const at of seen) for (const [a, b] of list) if (a === at) seen.add(b!)
    return seen.has(to)
  }
  let kept = others
  for (const arrow of others) {
    const rest = kept.filter((a) => a !== arrow)
    if (reaches(rest, arrow[0]!, arrow[1]!)) kept = rest
  }
  return kept
}

const [GAP, ROW, EDGE] = [36, 56, 34]

/** Worlds in rows by how many arrows away from the first they are. */
export function arrange(sizes: { width: number; height: number }[], list: number[][]): { boxes: Box[]; width: number; height: number; rows: number[] } {
  const rows = sizes.map((_, i): number => (i ? -1 : 0))
  const queue = [0]
  for (const from of queue)
    for (const [a, b] of list) {
      if (a !== from || rows[b!]! >= 0) continue
      rows[b!] = rows[from]! + 1
      queue.push(b!)
    }
  const last = Math.max(...rows)
  // S5 has no arrows: the others stand in rows of three
  let rest = 0
  rows.forEach((row, i) => row < 0 && (rows[i] = last + 1 + Math.floor(rest++ / 3)))
  const groups = Array.from({ length: Math.max(...rows) + 1 }, (_, r) => rows.flatMap((row, i) => (row === r ? [i] : [])))
  const wide = (group: number[]) => group.reduce((sum, i) => sum + sizes[i]!.width + GAP, -GAP)
  const width = Math.max(...groups.map(wide)) + 2 * EDGE
  const boxes: Box[] = []
  let y = EDGE
  for (const group of groups) {
    const height = Math.max(...group.map((i) => sizes[i]!.height))
    let x = (width - wide(group)) / 2
    for (const i of group) {
      boxes[i] = { x: x + sizes[i]!.width / 2, y: y + height / 2, ...sizes[i]! }
      x += sizes[i]!.width + GAP
    }
    y += height + ROW
  }
  return { boxes, width, height: y - ROW + EDGE, rows }
}

/** Start, control point and end of an arrow from the edge of one box to the edge of another; `bend` sideways. */
function curve(from: Box, to: Box, bend: number): number[] {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const length = Math.hypot(dx, dy)
  const [cx, cy] = [(from.x + to.x) / 2 - (dy / length) * bend, (from.y + to.y) / 2 + (dx / length) * bend]
  const border = (box: Box, gap: number) => {
    const [ux, uy] = [cx - box.x, cy - box.y]
    const scale = Math.min((box.width / 2 + gap) / Math.abs(ux), (box.height / 2 + gap) / Math.abs(uy))
    return [box.x + ux * scale, box.y + uy * scale]
  }
  return [...border(from, 0), cx, cy, ...border(to, 3)]
}
const places = Array.from({ length: 21 }, (_, i) => i / 20)
const along = (c: number[], axis: 0 | 1) => places.map((t) => (1 - t) ** 2 * c[axis]! + 2 * t * (1 - t) * c[axis + 2]! + t * t * c[axis + 4]!)

const MOST = 400
/** The arrows, bent so far that none runs behind a box between, and how far they reach to the sides. */
export function draw(boxes: Box[], rows: number[], list: number[][]): { paths: string[]; left: number; right: number } {
  let [left, right] = [0, 0]
  const paths = list.map(([a, b]) => {
    const [from, to] = [boxes[a!]!, boxes[b!]!]
    if (a === b) {
      const [x, y] = [from.x + from.width / 2, from.y]
      return `M ${x} ${y - 8} C ${x + 30} ${y - 24}, ${x + 30} ${y + 24}, ${x + 2} ${y + 9}`
    }
    // two between the same boxes stay apart
    const back = list.some(([c, d]) => c === b && d === a)
    const least = !back && rows[b!]! - rows[a!]! === 1 ? 0 : 26
    const clear = (c: number[]) => {
      const [xs, ys] = [along(c, 0), along(c, 1)]
      return boxes.every((box) => box === from || box === to || xs.every((x, i) => Math.abs(x - box.x) > box.width / 2 + 4 || Math.abs(ys[i]! - box.y) > box.height / 2 + 4))
    }
    let best = curve(from, to, least)
    for (let bend = least; bend < MOST && !clear(best); bend += 10) {
      const found = (back ? [bend] : [bend, -bend]).map((n) => curve(from, to, n)).find(clear)
      if (found) best = found
    }
    const xs = along(best, 0)
    left = Math.min(left, ...xs)
    right = Math.max(right, ...xs)
    const [x0, y0, x1, y1, x2, y2] = best.map((n) => n.toFixed(1))
    return `M ${x0} ${y0} Q ${x1} ${y1}, ${x2} ${y2}`
  })
  return { paths, left, right }
}
