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

/** An arrow from the edge of one box to the edge of another; `bend` sideways, so that two between the same boxes stay apart. */
export function curve(from: Box, to: Box, bend: number): string {
  if (from === to) {
    const [x, y] = [from.x + from.width / 2, from.y]
    return `M ${x} ${y - 8} C ${x + 30} ${y - 24}, ${x + 30} ${y + 24}, ${x + 2} ${y + 9}`
  }
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const length = Math.hypot(dx, dy)
  const [cx, cy] = [(from.x + to.x) / 2 - (dy / length) * bend, (from.y + to.y) / 2 + (dx / length) * bend]
  const border = (box: Box, gap: number) => {
    const [ux, uy] = [cx - box.x, cy - box.y]
    const scale = Math.min((box.width / 2 + gap) / Math.abs(ux), (box.height / 2 + gap) / Math.abs(uy))
    return `${(box.x + ux * scale).toFixed(1)} ${(box.y + uy * scale).toFixed(1)}`
  }
  return `M ${border(from, 0)} Q ${cx.toFixed(1)} ${cy.toFixed(1)}, ${border(to, 3)}`
}
