import { expect, test } from 'vitest'
import { LIMITS, type Formula, type Request } from '../contract'
import { interner } from './intern'
import { evaluator, wander } from './models'
import { solve } from './solve'

const atom = (name: string): Formula => ({ op: 'atom', name })
const not = (a: Formula): Formula => ({ op: 'not', args: [a] })
const bin = (op: 'and' | 'or' | 'imp' | 'iff', a: Formula, b: Formula): Formula => ({ op, args: [a, b] })
const argument = (logic: string, premises: Formula[], conclusion: Formula): Request => ({
  v: 1,
  id: 'x',
  logic,
  premises: premises.map((formula, i) => ({ id: `${i}`, formula })),
  conclusion,
})
function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

/** Random clauses of three, with a secret solution if `solvable`. */
function clauses(count: number, atoms: number, solvable: boolean, random: () => number): Formula[] {
  const secret = Array.from({ length: atoms }, () => random() < 0.5)
  const list: Formula[] = []
  while (list.length < count) {
    const picks = Array.from({ length: 3 }, () => [Math.floor(random() * atoms), random() < 0.5] as const)
    if (solvable && !picks.some(([i, sign]) => secret[i] === sign)) continue
    list.push(picks.map(([i, sign]) => (sign ? atom(`a${i}`) : not(atom(`a${i}`)))).reduce((a, b) => bin('or', a, b)))
  }
  return list
}

const value = (f: Formula, model: Record<string, unknown>): boolean => {
  if (f.op === 'atom') return model[f.name] === true
  const [a, b] = ('args' in f ? f.args : []) as [Formula, Formula]
  return f.op === 'not' ? !value(a, model) : f.op === 'or' ? value(a, model) || value(b, model) : f.op === 'and' && value(a, model) && value(b, model)
}

test('clause learning decides arguments with many atoms', () => {
  const random = mulberry32(1)
  for (let i = 0; i < 10; i++) {
    const premises = clauses(140, 36, true, random)
    const result = solve(argument('classical-propositional', premises, { op: 'bottom' }))
    expect(result.status).toBe('invalid')
    for (const f of premises) expect(value(f, result.countermodel!)).toBe(true)
  }
  // about as many clauses again as can still hold together
  for (let i = 0; i < 5; i++)
    expect(solve(argument('classical-propositional', clauses(145, 22, false, random), { op: 'bottom' }))).toMatchObject({ status: 'valid', warnings: ['inconsistent-premises'] })
})

test('the same with a third truth value', () => {
  const names = Array.from({ length: 60 }, (_, i) => atom(`a${i}`))
  const steps = names.slice(1).map((b, i) => bin('imp', names[i]!, b))
  for (const [logic, status] of [['k3-propositional', 'valid'], ['lp-propositional', 'invalid']] as const)
    expect(solve(argument(logic, [names[0]!, ...steps], names.at(-1)!)).status).toBe(status)
})

test('random search finds worlds that hold what is asked, or nothing', () => {
  const tools = interner()
  const share = (f: Formula) => tools.share([f, ...inside(f)]).shared.get(f)!
  const inside = (f: Formula): Formula[] => (f.op === 'atom' || !('args' in f) ? [] : (f.args as Formula[]).flatMap((g) => [g, ...inside(g)]))
  const random = mulberry32(2)
  const wanted = clauses(80, 30, true, random).map(share)
  const world = wander(wanted, [], false, performance.now() + 5000, random)!
  expect(wanted.every(evaluator(world))).toBe(true)
  const p = share(atom('p'))
  expect(wander([p, tools.not(p)], [], false, performance.now() + 50, random)).toBeUndefined()
})

test('a countermodel with more things than the ordered search tries is found by chance, and said to be', () => {
  const names = Array.from({ length: LIMITS.things + 2 }, (_, i) => 'abcdefghijklm'[i]!)
  const same = (a: string, b: string): Formula => ({ op: 'eq', args: [{ op: 'const', name: a }, { op: 'const', name: b }] })
  const different = names.flatMap((a, i) => names.slice(i + 1).map((b) => not(same(a, b))))
  const linked: Formula = { op: 'pred', name: 'R', args: [{ op: 'const', name: 'a' }, { op: 'const', name: 'b' }] }
  // without this, as many things as there are names are known to be enough
  const [x, y] = [{ op: 'var', name: 'x' }, { op: 'var', name: 'y' }] as const
  const serial: Formula = { op: 'forall', args: [x, { op: 'exists', args: [y, { op: 'pred', name: 'R', args: [x, y] }] }] }
  expect(solve(argument('classical-first-order', different, linked))).toMatchObject({ status: 'invalid', warnings: [] })
  const result = solve(argument('classical-first-order', [serial, ...different], linked))
  expect(result.status).toBe('invalid')
  expect(result.warnings).toContain('random-search')
  expect(new Set(Object.values(result.structure!.constants)).size).toBe(names.length)
})
