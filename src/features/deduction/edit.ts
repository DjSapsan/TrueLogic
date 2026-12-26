import type { Formula } from '../../contract'
import { check, key, type Line } from './check'

/** Keeps the lines at these places, in this order, and lets citations follow. */
const pick = (lines: Line[], places: number[]): Line[] =>
  places.map((n) => ({ ...lines[n]!, from: lines[n]!.from.map((m) => places.indexOf(m)) }))

/** Removes a line, its subproof if it is an assumption, and all that rests on them. */
export function remove(lines: Line[], at: number): Line[] {
  const within = check(lines, [], { classical: true, firstOrder: true }).map((c) => c.within)
  const gone = new Set<number>()
  lines.forEach((l, i) => {
    if (i === at || within[i]!.some((n) => gone.has(n)) || l.from.some((n) => gone.has(n))) gone.add(i)
  })
  return pick(lines, lines.flatMap((_, i) => (gone.has(i) ? [] : i)))
}

/** Puts the premises as they are now in front. Lost ones stay if something cites them. */
export function align(lines: Line[], premises: Formula[]): Line[] {
  const all = [...lines]
  const free = lines.flatMap((l, i) => (l.rule === 'premise' ? i : []))
  const places = premises.map((formula) => {
    const at = free.findIndex((n) => key(lines[n]!.formula) === key(formula))
    return at < 0 ? all.push({ formula, rule: 'premise', from: [], depth: 0 }) - 1 : free.splice(at, 1)[0]!
  })
  const lost = free.filter((n) => lines.some((l) => l.from.includes(n)))
  return pick(all, [...places, ...lost, ...lines.flatMap((l, i) => (l.rule === 'premise' ? [] : i))])
}
