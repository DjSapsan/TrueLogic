import type { Formula, Response } from '../contract'
import { evaluator } from './models'

const CASES = 20_000

/** Without identity only the inhabited regions matter, so all cases can be tried. */
export function venn(premises: Formula[], distinct: Formula[], constants: string[], atoms: string[], deadline: number): Response['venn'] {
  const predicates = [...new Set(distinct.flatMap((f) => (f.op === 'pred' ? f.name : [])))].sort()
  const monadic = distinct.every((f) => f.op !== 'eq' && (f.op !== 'pred' || f.args.length === 1))
  const regions = Array.from({ length: 2 ** predicates.length }, (_, i) => i)
  const cases = 2 ** regions.length * regions.length ** constants.length * 2 ** atoms.length
  if (!monadic || !predicates.length || predicates.length > 3 || cases > CASES) return

  const inhabited = new Set<number>()
  const places = constants.map(() => new Set<number>())
  const has = (set: number, region: number) => (set >> region) & 1
  for (let set = 1; set < 2 ** regions.length; set++) {
    if (performance.now() > deadline) return
    const things = regions.filter((r) => has(set, r))
    const facts = things.flatMap((r, thing) => predicates.flatMap((p, i) => (has(r, i) ? `${p} ${thing}` : [])))
    for (let n = 0; n < things.length ** constants.length * 2 ** atoms.length; n++) {
      let rest = n
      const world = { size: things.length, constants: {} as Record<string, number>, facts: new Set(facts) }
      for (const a of atoms) {
        if (rest % 2) world.facts.add(a)
        rest = Math.floor(rest / 2)
      }
      const chosen = constants.map((c) => {
        const thing = (world.constants[c] = rest % things.length)
        rest = Math.floor(rest / things.length)
        return things[thing]!
      })
      if (!premises.every(evaluator(world))) continue
      inhabited.add(set)
      chosen.forEach((region, i) => places[i]!.add(region))
    }
  }
  if (!inhabited.size) return

  const possible = [...inhabited].reduce((a, b) => a | b)
  const some: number[] = []
  const size = (set: number) => regions.filter((r) => has(set, r)).length
  for (const set of Array.from({ length: possible }, (_, i) => i + 1).sort((a, b) => size(a) - size(b))) {
    // That there is something at all goes without saying.
    if ((set & possible) !== set || (set === possible && size(set) > 1) || some.some((s) => (s & set) === s)) continue
    if ([...inhabited].every((i) => i & set)) some.push(set)
  }
  return {
    predicates,
    empty: regions.filter((r) => !has(possible, r)),
    some: some.map((set) => regions.filter((r) => has(set, r))),
    constants: Object.fromEntries(constants.map((c, i) => [c, [...places[i]!].sort((a, b) => a - b)])),
  }
}
