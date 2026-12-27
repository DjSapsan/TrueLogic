import { expect, test } from 'vitest'
import type { Formula, Term } from '../../contract'
import { logics } from '../../engine/logics'
import { syntax } from '../../syntax'
import { BOUNDS, fraction, percent, support, type Answer, type Support } from './support'

const logic = logics.find((l) => l.firstOrder)!
const read = (text: string): Formula => {
  const result = syntax.parse(text, logic)
  if (!result.ok) throw new Error(`${text}: ${result.code}`)
  return result.formula
}
/** “p, q ∴ r” */
const ask = (text: string, others = 1, priors: Record<string, number> = {}) => {
  const [premises, conclusion] = text.split('∴') as [string, string]
  return support({ premises: premises.trim() ? premises.split(', ').map(read) : [], conclusion: read(conclusion), priors, others })
}
const show = ({ before, after, effect }: Support) =>
  `${before.over}/${before.under} ${after ? `${after.over}/${after.under}` : 'undefined'} ${'-=+'[effect + 1]}`
const both = (answer: ReturnType<typeof ask>) => {
  if (typeof answer === 'string') throw new Error(answer)
  return [show(answer.learning), show(answer.static)]
}

test.each<[string, Record<string, number>, string]>([
  ['∴ p', {}, '1/2 1/2 ='],
  ['p ∨ q ∴ p', {}, '1/2 2/3 +'],
  ['r → w, w ∴ r', {}, '1/2 1/2 ='],
  ['r → w ∴ r', {}, '1/2 1/3 -'],
  ['r → w, w ∴ r', { r: 10, w: 20 }, '1/10 1/10 ='],
  ['d ∨ f ∴ d', { d: 1, f: 5 }, '1/100 20/119 +'],
  ['p ∴ q', { q: 12.5 }, '1/8 1/8 ='],
  ['p → q, p ∴ q', {}, '1/2 1/1 +'],
  ['p ↔ q, ¬q ∴ p', { p: 30 }, '3/10 0/1 -'],
  ['p ∨ q, p ∴ q', { p: 30 }, '1/2 1/2 ='],
  ['p, ¬p ∴ q', {}, '1/2 undefined ='],
  ['p ∴ q', { p: 0 }, '1/2 undefined ='],
  ['q ∴ p', { p: 100 }, '1/1 1/1 ='],
])('statements: %s with %o', (text, priors, expected) => expect(both(ask(text, 0, priors))).toEqual([expected, expected]))

test('rule of succession: after n cases, (n + 1) / (n + 2) by m*, 1 / 2 by m†', () => {
  const names = [...'abcdefghij']
  for (let n = 0; n < 10; n++)
    for (const others of [0, 1, 50]) {
      const text = `${names.slice(0, n).map((a) => `F${a}`).join(', ')} ∴ F${names[n]}`
      const { learning, static: still } = ask(text, others) as Answer
      expect(learning.after!.over * BigInt(n + 2)).toBe(learning.after!.under * BigInt(n + 1))
      expect(learning.effect).toBe(n ? 1 : 0)
      expect(show(still)).toBe('1/2 1/2 =')
    }
})

test('a law about N things after n cases: (n + 1) / (N + 1) by m*, 1 / 2^(N − n) by m†', () => {
  expect(both(ask('Fa, Fb, Fc ∴ ∀xFx', 7))).toEqual(['1/11 4/11 +', '1/1024 1/128 +'])
  expect(both(ask('Fa, Fb, Fc ∴ ∀xFx', 0))).toEqual(['1/4 1/1 +', '1/8 1/1 +'])
  expect(both(ask('Fa, ¬Fb ∴ ∀xFx', 5))).toEqual(['1/8 0/1 -', '1/128 0/1 -'])
})

test('more predicates make more kinds, so the same cases teach less', () => {
  expect(both(ask('Fa, Fb, Fc ∴ Fd'))[0]).toBe('1/2 4/5 +')
  expect(both(ask('Fa, Fb, Fc, Ga ∨ ¬Ga ∴ Fd'))[0]).toBe('1/2 5/7 +')
})

test('what cannot be calculated is refused', () => {
  expect(ask('Rab ∴ Rba')).toBe('relations')
  expect(ask('∴ ∀x x = x')).toBe('identity')
  expect(ask('Fa, Gb, Hc, Ia, Jb ∴ Fd')).toBe('large')
  expect(ask('Fa, Gb, Hc, Ia ∴ Fd1')).toBe('large')
  expect(ask(`∴ ${Array.from({ length: BOUNDS.atoms + 1 }, (_, i) => `p${i}`).join(' ∧ ')}`)).toBe('large')
  expect(ask([...'abcdefgh'].map((a) => `F${a} → G${a}`).join(', ') + ' ∴ ∀x(Fx → Gx)')).toBe('large')
  expect(ask('Fa ∴ Fb', BOUNDS.others + 1)).toBe('large')
  expect(support({ premises: [], conclusion: { op: 'box', args: [read('p')] } as unknown as Formula, priors: {}, others: 0 })).toBe('other')
})

test('the largest questions that are answered do not hold up the page', () => {
  const spent = (text: string, others: number) => {
    const start = performance.now()
    expect(typeof ask(text, others)).toBe('object')
    return performance.now() - start
  }
  const times = {
    atoms: spent(`∴ ${Array.from({ length: BOUNDS.atoms }, (_, i) => `p${i}`).join(' ∧ ')}`, 0),
    names: spent([...'abcdefghijklmn'].map((a) => `F${a}`).join(', ') + ' ∴ ∀xFx', 1000),
    pairs: spent([...'abcdefg'].map((a) => `F${a} → G${a}`).join(', ') + ' ∴ ∀x(Fx → Gx)', 1000),
    kinds: spent('Fa ∧ Ga → Ha ∧ Ia ∴ ∀x(Fx ∧ Gx → Hx ∧ Ix)', 1000),
  }
  for (const [what, ms] of Object.entries(times)) expect(ms, what).toBeLessThan(600)
})

test('percent and fraction', () => {
  const r = (over: bigint, under: bigint) => ({ over, under })
  expect([r(2n, 3n), r(1n, 1n), r(0n, 1n), r(1n, 2n), r(99999n, 100000n), r(1n, 99999n)].map(percent)).toEqual(['66.7%', '100%', '0%', '50%', '> 99.9%', '< 0.1%'])
  expect([r(2n, 3n), r(1n, 1n), r(1n, 123456789n)].map(fraction)).toEqual(['2/3', '', ''])
})

// Brute force: every state of a small universe, one at a time.
function mulberry32(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n)
  }
}
interface State {
  /** Kind of each thing; the named ones come first. */
  kinds: number[]
  things: Record<string, number>
  atoms: Record<string, boolean>
  predicates: string[]
}
function truth(f: Formula, s: State): boolean {
  switch (f.op) {
    case 'atom':
      return s.atoms[f.name]!
    case 'pred':
      return ((s.kinds[s.things[f.args[0]!.name]!]! >> s.predicates.indexOf(f.name)) & 1) === 1
    case 'forall':
    case 'exists': {
      const [x, body] = f.args
      const cases = s.kinds.map((_, i) => truth(body, { ...s, things: { ...s.things, [x.name]: i } }))
      return f.op === 'forall' ? cases.every(Boolean) : cases.some(Boolean)
    }
    case 'not':
      return !truth(f.args[0], s)
    case 'and':
      return truth(f.args[0], s) && truth(f.args[1], s)
    case 'or':
      return truth(f.args[0], s) || truth(f.args[1], s)
    case 'imp':
      return !truth(f.args[0], s) || truth(f.args[1], s)
    case 'iff':
      return truth(f.args[0], s) === truth(f.args[1], s)
    default:
      return f.op === 'top'
  }
}
const symbolsOf = (f: Formula | Term): (Formula | Term)[] => [f, ...('args' in f ? (f.args as (Formula | Term)[]).flatMap(symbolsOf) : [])]

function byStates(premises: Formula[], conclusion: Formula, priors: Record<string, number>, others: number): [learning: number[], still: number[]] {
  const all = [...premises, conclusion].flatMap(symbolsOf)
  const names = (op: string) => [...new Set(all.flatMap((s) => (s.op === op && 'name' in s ? s.name : [])))]
  const [atoms, predicates, constants] = [names('atom'), names('pred'), names('const')]
  const size = Math.max(1, constants.length + others)
  const kinds = 2 ** predicates.length
  const states = Array.from({ length: kinds ** size }, (_, n) => Array.from({ length: size }, (_, i) => Math.floor(n / kinds ** i) % kinds))
  const makeUp = (state: number[]) => state.toSorted().join()
  const alike = new Map<string, number>()
  for (const s of states) alike.set(makeUp(s), (alike.get(makeUp(s)) ?? 0) + 1)
  return [(s: number[]) => 1 / alike.size / alike.get(makeUp(s))!, () => 1 / states.length].map((measure) => {
    let [given, joint, claim] = [0, 0, 0]
    for (let row = 0; row < 2 ** atoms.length; row++) {
      const values = Object.fromEntries(atoms.map((a, i) => [a, ((row >> i) & 1) === 1]))
      const weight = atoms.reduce((w, a) => (w * (values[a] ? (priors[a] ?? 50) : 100 - (priors[a] ?? 50))) / 100, 1)
      for (const state of states) {
        const s = { kinds: state, things: Object.fromEntries(constants.map((c, i) => [c, i])), atoms: values, predicates }
        const [p, c] = [premises.every((f) => truth(f, s)), truth(conclusion, s)]
        const w = weight * measure(state)
        if (p) given += w
        if (c) claim += w
        if (p && c) joint += w
      }
    }
    return [claim, given, joint]
  }) as [number[], number[]]
}

test('agrees with counting every state on random arguments', () => {
  const seen = { plus: 0, minus: 0, same: 0, impossible: 0 }
  for (let seed = 0; seed < 1500; seed++) {
    const below = mulberry32(seed)
    const predicates = 'FG'.slice(0, 1 + below(2))
    const others = below(3)
    const formula = (depth: number, bound: string[]): Formula => {
      if (!depth || !below(5)) {
        if (!below(4)) return { op: 'atom', name: 'pq'[below(2)]! }
        if (!below(15)) return { op: below(2) ? 'top' : 'bottom' }
        const term: Term = bound.length && below(4) ? { op: 'var', name: bound[below(bound.length)]! } : { op: 'const', name: 'ab'[below(2)]! }
        return { op: 'pred', name: predicates[below(predicates.length)]!, args: [term] }
      }
      const pick = below(8)
      if (pick < 2) return { op: 'not', args: [formula(depth - 1, bound)] }
      if (pick < 5) return { op: (['and', 'or', 'imp', 'iff'] as const)[below(4)]!, args: [formula(depth - 1, bound), formula(depth - 1, bound)] }
      const x = 'xy'[below(2)]!
      return { op: below(2) ? 'forall' : 'exists', args: [{ op: 'var', name: x }, formula(depth - 1, [...bound, x])] }
    }
    const premises = Array.from({ length: below(3) }, () => formula(3, []))
    const conclusion = formula(3, [])
    const priors = { p: below(101) }
    const answer = support({ premises, conclusion, priors, others })
    if (typeof answer === 'string') throw new Error(answer)
    const expected = byStates(premises, conclusion, priors, others)
    ;[answer.learning, answer.static].forEach((found, i) => {
      const [claim, given, joint] = expected[i]! as [number, number, number]
      const value = ({ over, under }: { over: bigint; under: bigint }) => Number(over) / Number(under)
      expect(value(found.before), `seed ${seed}`).toBeCloseTo(claim, 9)
      if (given < 1e-12) {
        seen.impossible++
        return expect(found.after).toBeNull()
      }
      expect(value(found.after!), `seed ${seed}`).toBeCloseTo(joint / given, 9)
      const change = joint / given - claim
      expect(found.effect, `seed ${seed}`).toBe(Math.abs(change) < 1e-9 ? 0 : Math.sign(change))
      seen[found.effect > 0 ? 'plus' : found.effect ? 'minus' : 'same']++
    })
  }
  for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(50)
})
