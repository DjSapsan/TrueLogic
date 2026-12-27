import { expect, test } from 'vitest'
import { LIMITS, parts, type Formula, type Kind, type Solve, type Term } from '../../contract'
import { logics } from '../../engine/logics'
import { solve } from '../../engine/solve'
import { syntax } from '../../syntax'
import { asker, explore, key, opposite, statements, type Findings } from './explore'

const logic = logics.find((l) => l.firstOrder)!
const read = (text: string): Formula => {
  const result = syntax.parse(text, logic)
  if (!result.ok) throw new Error(`${text}: ${result.code}`)
  return result.formula
}
const print = (f: Formula) => syntax.print(f, logic)
const honest: Solve = async (request) => solve(request)

function symbols(formulas: Formula[]) {
  const all = new Map<string, { kind: Kind; symbol: string; places: number }>()
  const walk = (f: Formula | Term) => {
    if (f.op === 'atom' || f.op === 'const' || f.op === 'pred') all.set(f.op + f.name, { kind: f.op, symbol: f.name, places: f.op === 'pred' ? f.args.length : 0 })
    if ('args' in f) f.args.forEach(walk)
  }
  formulas.forEach(walk)
  return [...all.values()].sort((a, b) => a.symbol.localeCompare(b.symbol))
}

async function findings(premises: Formula[], conclusion: Formula | null = null, solver = honest, ms = Infinity) {
  let last: Findings = {}
  const facts = statements(symbols([...premises, ...(conclusion ? [conclusion] : [])]), premises)
  await explore({ logic: logic.id, premises: premises.map((formula, i) => ({ id: `P${i + 1}`, formula, axiom: false })), conclusion, facts }, solver, (f) => (last = f), ms)
  return { ...last, facts }
}

const cases: [premises: string, conclusion: string, values: string, consequences: string[], explained: string[]][] = [
  ['r → w', '', 'r possible, w possible', ['¬w ∴ ¬r'], []],
  ['r → w, ¬w', '', 'r impossible, w impossible', ['∴ ¬r'], []],
  ['r → w, w', 'r', 'r possible, w forced', [], ['w: r', '∴ r: w → r']],
  ['r → w, s → w, w', '', 'r possible, s possible, w forced', [], ['w: r | s']],
  ['r → w, s → w, w, ¬r', '', 'r impossible, s possible, w forced', [], ['w: s']],
  ['r → w', 'w', 'r possible, w possible', ['¬w ∴ ¬r'], ['∴ w: r']],
  ['p ∧ q → r, r', '', 'p possible, q possible, r forced', [], ['r: p, q']],
  ['p → q, q → r', '', 'p possible, q possible, r possible', ['p ∴ r', '¬q ∴ ¬p', '¬r ∴ ¬q'], []],
  ['p ∧ q → r', '', 'p possible, q possible, r possible', ['¬r ∴ ¬(p ∧ q)'], []],
  ['p → q', 'p → r', 'p possible, q possible, r possible', ['¬q ∴ ¬p'], ['∴ p → r: q → r']],
  ['∀x(Hx → Mx), Hs', 'Ms', 'H(s) forced, M(s) forced', ['∴ M(s)', '∴ ∀x (¬M(x) → ¬H(x))'], []],
  ['Hs', 'Ms', 'H(s) forced, M(s) possible', [], ['∴ M(s): ∀x (H(x) → M(x))']],
  ['∀x(Bx → Cx), Bu', '∃xGx', 'B(u) forced, C(u) forced, G(u) possible', ['∴ C(u)', '∴ ∀x (¬C(x) → ¬B(x))'], ['∴ ∃x G(x): ∀x (B(x) → G(x)) | ∀x (C(x) → G(x))']],
  ['∀x(Gx → Hx), ∀x(Hx → Mx)', '', '', ['∴ ∀x (G(x) → M(x))', '∴ ∀x (¬H(x) → ¬G(x))', '∴ ∀x (¬M(x) → ¬H(x))'], []],
  ['∀x(Gx → Hx)', '∀x(Gx → Mx)', '', ['∴ ∀x (¬H(x) → ¬G(x))'], ['∴ ∀x (G(x) → M(x)): ∀x (H(x) → M(x))']],
  ['∀x(Mx → Px), ∃x(Sx ∧ Mx)', '', '', ['∴ ∃x (M(x) ∧ P(x))', '∴ ∃x (P(x) ∧ S(x))', '∴ ∀x (¬P(x) → ¬M(x))'], []],
  // a premise turned round is listed once, also if others entail it too
  ['∀x(Hx → ¬Fx), ∀x(Fx → Gx), ∀x(Hx → ¬Gx)', '', '', ['∴ ∀x (F(x) → ¬H(x))', '∴ ∀x (¬G(x) → ¬F(x))', '∴ ∀x (G(x) → ¬H(x))'], []],
]
test.each(cases)('%s ∴ %s', async (premises, conclusion, values, consequences, explained) => {
  const found = await findings(premises.split(', ').map(read), conclusion ? read(conclusion) : null)
  expect(found.facts.map((f) => `${print(f)} ${found.values![key(f)]}`).join(', ')).toBe(values)
  expect(found.consequences!.map((c) => `${c.given.map(print)} ∴ ${print(c.formula)}`.trim())).toEqual(consequences)
  expect(found.explained!.map((e) => `${e.id ? '' : '∴ '}${print(e.formula)}: ${e.by.map((b) => b.map(print).join(', ')).join(' | ')}`)).toEqual(explained)
  expect(found.partial).toBe(false)
})

test('contradictory premises settle nothing', async () => {
  expect(await findings(['p', '¬p', 'q → r'].map(read))).toMatchObject({ conflict: true })
  expect((await findings(['p', '¬p'].map(read))).values).toBeUndefined()
})

test('what cannot be settled in time is unknown, and said to be', async () => {
  const lost: Solve = async ({ id }) => ({ v: 1, id, status: 'unknown', warnings: ['limit-time'] })
  for (const found of [await findings([read('p → q'), read('q')], read('p'), lost), await findings([read('p → q'), read('q')], read('p'), honest, 0)])
    expect(found).toMatchObject({ values: { [key(read('p'))]: 'unknown', [key(read('q'))]: 'unknown' }, consequences: [], explained: [], partial: true })
})

test('statements are those about particular things', () => {
  const texts = (...formulas: string[]) => statements(symbols(formulas.map(read)), formulas.map(read)).map(print)
  expect(texts('p → ∀x(Fx → Rxa)', 'Fb')).toEqual(['p', 'F(a)', 'F(b)', 'R(a, a)', 'R(a, b)', 'R(b, a)', 'R(b, b)'])
  expect(texts('∀xFx')).toEqual([])
  // too many to list them all
  expect(texts('Rab ∧ Rcd ∧ Ref ∧ Rgg')).toEqual(['R(a, b)', 'R(c, d)', 'R(e, f)', 'R(g, g)'])
})

function mulberry32(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * below)
  }
}
const CONNECTIVES = ['and', 'or', 'imp', 'iff'] as const

type Row = Record<string, boolean>
function truth(f: Formula, row: Row): boolean {
  const [a, b] = parts(f).map((p) => truth(p, row)) as [boolean, boolean]
  if (f.op === 'atom') return row[f.name]!
  return { not: !a, and: a && b, or: a || b, imp: !a || b, iff: a === b, top: true, bottom: false }[f.op as 'not']
}

test('agrees with truth tables on random premises', async () => {
  const count = { conflict: 0, settled: 0, links: 0, single: 0, pairs: 0 }
  for (let seed = 0; seed < 600; seed++) {
    const below = mulberry32(seed)
    const letter = (): Formula => ({ op: 'atom', name: 'pqrs'[below(4)]! })
    const random = (depth: number): Formula => {
      if (!depth || !below(4)) return below(3) ? letter() : opposite(letter())
      return { op: CONNECTIVES[below(4)]!, args: [random(depth - 1), random(depth - 1)] }
    }
    const premises = Array.from({ length: 1 + below(4) }, () => random(2))
    const conclusion = below(3) ? random(1) : null
    const found = await findings(premises, conclusion)
    const { facts } = found
    const rows = Array.from({ length: 16 }, (_, n): Row => ({ p: !!(n & 1), q: !!(n & 2), r: !!(n & 4), s: !!(n & 8) }))
    const where = (...claims: Formula[]) => rows.filter((row) => claims.every((f) => truth(f, row)))
    const follows = (from: Row[], f: Formula) => from.every((row) => truth(f, row))
    const about = `seed ${seed}: ${premises.map(print).join('; ')} ∴ ${conclusion && print(conclusion)}`
    const models = where(...premises)
    expect(!!found.conflict, about).toBe(!models.length)
    if (!models.length) {
      count.conflict++
      continue
    }
    expect(found.partial).toBe(false)

    const said = new Set(premises.map(key))
    const told = new Set(found.consequences!.map((c) => [...c.given, c.formula].map(key).join()))
    for (const f of facts) {
      const settled = follows(models, f) ? f : follows(models, opposite(f)) ? opposite(f) : null
      expect(found.values![key(f)], about).toBe(!settled ? 'possible' : settled === f ? 'forced' : 'impossible')
      if (settled) expect(told.has(key(settled)), about).toBe(!said.has(key(settled)))
      if (settled) count.settled++
    }
    for (const { given, formula, from } of found.consequences!) {
      const needed = premises.filter((_, i) => from.includes(`P${i + 1}`))
      expect(follows(where(...needed, ...given), formula), about).toBe(true)
      expect(where(...premises, ...given).length, about).toBeGreaterThan(0)
    }
    const open = facts.filter((f) => found.values![key(f)] === 'possible')
    for (const [i, a] of open.entries())
      for (const b of open.slice(i + 1))
        for (const p of [a, opposite(a)])
          for (const q of [b, opposite(b)]) {
            if (!follows(where(...premises, p), q)) continue
            const forms = [[p, q], [opposite(q), opposite(p)]] as const
            const news = forms.filter(([c, d]) => !said.has(key({ op: 'imp', args: [c, d] })))
            expect(news.filter((form) => told.has(form.map(key).join())).length, about).toBe(news.length ? 1 : 0)
            count.links++
          }

    const targets = [...new Map(premises.filter((f) => facts.some((g) => [key(g), key(opposite(g))].includes(key(f)))).map((f) => [key(f), f])).values()]
    for (const target of [...targets, ...(conclusion ? [conclusion] : [])]) {
      const isPremise = target !== conclusion
      const rest = isPremise ? premises.filter((f) => key(f) !== key(target)) : premises
      const explains = (by: Formula[]) => where(...rest, ...by).length > 0 && follows(where(...rest, ...by), target)
      const good = (by: Formula[]) =>
        explains(by) && !follows(where(...by), target) && !(target.op === 'imp' && follows(where(...rest, ...by), opposite(target.args[0])))
      const literals = [...facts, ...facts.map(opposite)].filter((h) => key(h) !== key(target))
      const expected = follows(where(...rest), target)
        ? []
        : [
            ...literals.filter((h) => good([h])).map((h) => [h]),
            ...literals.flatMap((a, i) => literals.slice(i + 1).map((b) => [a, b])).filter((pair) => good(pair) && !pair.some((h) => explains([h]))),
          ]
      const by = found.explained!.find((e) => !!e.id === isPremise && key(e.formula) === key(target))?.by ?? []
      const names = (sets: Formula[][]) => sets.map((set) => set.map(key).sort().join()).sort()
      expect(names(by.filter((set) => set.length > 1 || set[0]!.op !== 'imp')), about).toEqual(names(expected))
      for (const set of by) expect(good(set), about).toBe(true)
      for (const set of expected) count[set.length > 1 ? 'pairs' : 'single']++
    }
  }
  for (const [what, times] of Object.entries(count)) expect(times, what).toBeGreaterThan(30)
})

test('a countermodel kept from before answers as the engine would', async () => {
  let [asked, answered, compared] = [0, 0, 0]
  const quick: Solve = async (request) => (answered++, solve(request, { ...LIMITS, ms: 60 }))
  for (let seed = 0; seed < 60; seed++) {
    const below = mulberry32(seed)
    const random = (depth: number, bound: string[]): Formula => {
      const term = (): Term => (bound.length && below(3) ? { op: 'var', name: bound[below(bound.length)]! } : { op: 'const', name: 'ab'[below(2)]! })
      if (!depth || !below(5)) {
        const pick = below(8)
        if (pick === 0) return { op: 'atom', name: 'p' }
        if (pick === 1) return { op: 'eq', args: [term(), term()] }
        return pick < 4 ? { op: 'pred', name: 'R', args: [term(), term()] } : { op: 'pred', name: 'FG'[below(2)]!, args: [term()] }
      }
      const pick = below(7)
      if (pick < 2) return { op: 'not', args: [random(depth - 1, bound)] }
      if (pick < 4) return { op: CONNECTIVES[below(4)]!, args: [random(depth - 1, bound), random(depth - 1, bound)] }
      const name = 'xyz'[bound.length]!
      return { op: below(2) ? 'forall' : 'exists', args: [{ op: 'var', name }, random(depth - 1, [...bound, name])] }
    }
    const premises = Array.from({ length: 1 + below(2) }, (_, i) => ({ id: `${i}`, formula: random(3, []) }))
    const ask = asker(premises, logic.id, quick)
    for (let i = 0; i < 25; i++) {
      const [conclusion, given] = [random(2, []), below(2) ? [random(1, [])] : []]
      asked++
      const mine = await ask(conclusion, given)
      const claims = [...premises, ...given.map((formula) => ({ id: '+', formula }))]
      const { status } = solve({ v: 1, id: '', logic: logic.id, premises: claims, conclusion }, { ...LIMITS, ms: 60 })
      if (mine === undefined || status === 'unknown') continue
      compared++
      expect(mine === null, `${claims.map((c) => print(c.formula)).join('; ')} ∴ ${print(conclusion)}`).toBe(status === 'invalid')
    }
  }
  expect(compared).toBeGreaterThan(asked * 0.9)
  expect(answered).toBeLessThan(asked * 0.8)
})

test.each([
  ['k3-propositional', 'p → q, p', 'p forced, q forced'],
  ['k3-propositional', 'p ∨ q, ¬p', 'p impossible, q forced'],
  ['lp-propositional', 'p → q, p', 'p forced, q possible'],
  ['lp-propositional', 'p, ¬p, ¬q', 'p both, q refuted'],
  ['intuitionistic-propositional', '¬¬p, ¬q', 'p possible, q impossible'],
])('%s: %s', async (id, premises, values) => {
  const formulas = premises.split(', ').map(read)
  const facts = statements(symbols(formulas), formulas)
  let found: Findings = {}
  await explore({ logic: id, premises: formulas.map((formula, i) => ({ id: `${i}`, formula, axiom: false })), conclusion: null, facts }, honest, (f) => (found = f), Infinity)
  expect(facts.map((f) => `${print(f)} ${found.values![key(f)]}`).join(', ')).toBe(values)
})

test.each(logics.filter((l) => l.middle || l.frame))('a countermodel of $id kept from before answers as the engine would', async ({ id, connectives }) => {
  const modal = connectives.some((c) => c.op === 'box')
  for (let seed = 0; seed < 150; seed++) {
    const below = mulberry32(seed)
    const random = (depth: number): Formula => {
      if (!depth || !below(5)) return { op: 'atom', name: 'pqr'[below(3)]! }
      if (modal && below(3) === 0) return { op: below(2) ? 'box' : 'diamond', args: [random(depth - 1)] }
      if (below(3) === 0) return { op: 'not', args: [random(depth - 1)] }
      return { op: CONNECTIVES[below(4)]!, args: [random(depth - 1), random(depth - 1)] }
    }
    const premises = Array.from({ length: below(3) }, (_, i) => ({ id: `${i}`, formula: random(3) }))
    const ask = asker(premises, id, honest)
    for (let i = 0; i < 15; i++) {
      const conclusion = random(2)
      const { status } = solve({ v: 1, id: '', logic: id, premises, conclusion })
      expect((await ask(conclusion)) === null, `${premises.map((c) => key(c.formula)).join('; ')} ∴ ${key(conclusion)}`).toBe(status === 'invalid')
    }
  }
})
