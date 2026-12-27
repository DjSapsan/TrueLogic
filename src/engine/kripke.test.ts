import { expect, test } from 'vitest'
import { LIMITS, matches, parts, schema, type Formula, type Logic, type Proof, type Request, type Response } from '../contract'
import { syntax } from '../syntax'
import { logics } from './logics'
import { solve } from './solve'

const framed = logics.filter((l) => l.frame)
const named = (id: string) => logics.find((l) => l.id === id)!
const modal = named('modal-k')
const read = (text: string): Formula => {
  const result = syntax.parse(text, modal)
  if (!result.ok) throw new Error(`${text}: ${result.code}`)
  return result.formula
}
const argument = (logic: Logic, premises: Formula[], conclusion: Formula): Request => ({
  v: 1,
  id: 'x',
  logic: logic.id,
  premises: premises.map((formula, i) => ({ id: `${i}`, formula })),
  conclusion,
})

// Oracle: worlds are bits, a formula is the set of worlds where it is true.
interface Small {
  /** By world, the set of worlds it sees. */
  sees: number[]
  facts: Record<string, number>
}
function where(f: Formula, m: Small, later: boolean): number {
  const all = 2 ** m.sees.length - 1
  const box = (set: number) => m.sees.reduce((found, seen, w) => (seen & ~set ? found : found | (1 << w)), 0)
  if (f.op === 'atom') return m.facts[f.name] ?? 0
  if (f.op === 'top') return all
  if (f.op === 'bottom') return 0
  const [a, b] = parts(f).map((g) => where(g, m, later)) as [number, number]
  const always = later ? box : (set: number) => set
  switch (f.op) {
    case 'and':
      return a & b
    case 'or':
      return a | b
    case 'not':
      return always(all & ~a)
    case 'imp':
      return always((all & ~a) | b)
    case 'iff':
      return always(all & ~(a ^ b))
    case 'box':
      return box(a)
    case 'diamond':
      return all & ~box(all & ~a)
  }
  throw new Error(f.op)
}
const reflexive = (sees: number[]) => sees.every((seen, w) => (seen >> w) & 1)
const transitive = (sees: number[]) => sees.every((seen) => sees.every((further, v) => !((seen >> v) & 1) || !(further & ~seen)))
const fits: Record<NonNullable<Logic['frame']>, (sees: number[]) => boolean> = {
  k: () => true,
  t: (sees) => !!reflexive(sees),
  s4: (sees) => !!reflexive(sees) && transitive(sees),
  s5: (sees) => sees.every((seen) => seen === 2 ** sees.length - 1),
  intuitionistic: (sees) => !!reflexive(sees) && transitive(sees),
}
const lasting = ({ sees, facts }: Small) => Object.values(facts).every((set) => sees.every((seen, w) => !((set >> w) & 1) || !(seen & ~set)))
function* smallModels(frame: NonNullable<Logic['frame']>, atoms: string[], most: number): Generator<Small> {
  for (let n = 1; n <= most; n++)
    for (let r = 0; r < 2 ** (n * n); r++) {
      const sees = Array.from({ length: n }, (_, w) => (r >> (w * n)) & (2 ** n - 1))
      if (!fits[frame](sees)) continue
      for (let v = 0; v < 2 ** (n * atoms.length); v++) {
        const model = { sees, facts: Object.fromEntries(atoms.map((name, i) => [name, (v >> (i * n)) & (2 ** n - 1)])) }
        if (frame !== 'intuitionistic' || lasting(model)) yield model
      }
    }
}
const refutes = (m: Small, premises: Formula[], conclusion: Formula, later: boolean) =>
  premises.every((f) => where(f, m, later) & 1) && !(where(conclusion, m, later) & 1)

function reported({ access, names, facts }: NonNullable<Response['worlds']>): Small {
  const set = (list: number[]) => list.reduce((bits, i) => bits | (1 << i), 0)
  return {
    sees: names.map((_, w) => set(access.flatMap(([a, b]) => (a === w ? b! : [])))),
    facts: Object.fromEntries([...new Set(facts.flat())].map((name) => [name, set(facts.flatMap((atoms, w) => (atoms.includes(name) ? w : [])))])),
  }
}

function mulberry32(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n)
  }
}
function randomArgument(seed: number, logic: Logic): Request {
  const below = mulberry32(seed)
  const formula = (size: number): Formula => {
    if (size < 2) return below(15) ? { op: 'atom', name: 'pq'[below(2)]! } : { op: below(2) ? 'top' : 'bottom' }
    const pick = below(logic.frame === 'intuitionistic' ? 5 : 8)
    if (pick > 4) return { op: below(3) ? 'box' : 'diamond', args: [formula(size - 1)] }
    if (!pick) return { op: 'not', args: [formula(size - 1)] }
    const left = 1 + below(size - 1)
    return { op: (['imp', 'and', 'or', 'imp', 'iff'] as const)[below(5)]!, args: [formula(left), formula(size - left)] } as Formula
  }
  return argument(logic, Array.from({ length: below(4) }, () => formula(1 + below(8))), formula(1 + below(9)))
}

type Line = { f: Formula; yes: boolean; at: string }
const same = (f: Formula, g: Formula) => JSON.stringify(f) === JSON.stringify(g)
const imp = (a: Formula, b: Formula): Formula => ({ op: 'imp', args: [a, b] })
/** Every step must be an instance of its rule. `edges`: which world was reached from which. */
function checkTableau(node: Proof, frame: NonNullable<Logic['frame']>, lines = new Map<string, Line>(), edges = new Map<string, string>()) {
  const later = frame === 'intuitionistic'
  const plain = (f: Formula, yes: boolean, at: string): Line => (!later && yes && f.op === 'not' ? { f: f.args[0], yes: false, at } : { f, yes, at })
  const way = (w: string): string[] => (edges.has(w) ? [...way(edges.get(w)!), w] : [w])
  const sees = (a: string, b: string) =>
    frame === 's5' || (frame === 'k' ? edges.get(b) === a : frame === 't' ? a === b || edges.get(b) === a : way(b).includes(a))

  const here = new Map(lines)
  node.formulas.forEach((f, i) => here.set(node.ids![i]!, plain(f, node.signs?.[i] ?? true, node.worlds![i]!)))
  if (node.closed) {
    const [a, b] = node.from.map((id) => lines.get(id)!)
    if (b) {
      expect(same(a!.f, b.f) && a!.yes !== b.yes).toBe(true)
      const [yes, no] = a!.yes ? [a!, b] : [b, a!]
      expect(yes.at === no.at || (node.rule === 'persistence' && later && sees(yes.at, no.at))).toBe(true)
    } else expect(a!.f.op).toBe(a!.yes ? 'bottom' : 'top')
    return
  }
  expect(node.children.length).toBeGreaterThan(0)
  const { rule } = node.children[0]!
  const cited = node.children[0]!.from.map((id) => here.get(id)!)
  if (node.children[0]!.closed) return checkTableau(node.children[0]!, frame, here, edges)
  const { f, yes, at } = cited[0]!
  const added = node.children.map((c) => c.formulas.map((g, i) => plain(g, c.signs?.[i] ?? true, c.worlds![i]!)))
  const to = added.flat()[0]!.at
  expect(added.flat().every((l) => l.at === to)).toBe(true)
  const [a, b] = parts(f) as [Formula, Formula]
  const put = (g: Formula, truth: boolean) => plain(g, truth, to)
  const next = new Map(edges)
  let cases: Line[][]
  const wide = later ? yes && (f.op === 'imp' || f.op === 'not') : (f.op === 'box' && yes) || (f.op === 'diamond' && !yes)
  const fresh = ['box-false', 'diamond-true', 'later-imp-not-true', 'later-not-not-true'].includes(rule)
  if (fresh) {
    expect(edges.has(to) || to === 'w1' || [...here.values()].some((l) => l.at === to)).toBe(false)
    next.set(to, at)
  } else if (wide) expect(sees(at, to), rule).toBe(true)
  else expect(to).toBe(at)
  if (f.op === 'box' || f.op === 'diamond') cases = [[put(a, yes)]]
  else if (later && rule === 'later-consequent') {
    expect(cited[1]!.yes && same(cited[1]!.f, a) && sees(cited[1]!.at, at)).toBe(true)
    cases = [[put(b, false)]]
  } else if (later && f.op === 'imp') cases = yes ? [[put(a, false)], [put(b, true)]] : [[put(a, true), put(b, false)]]
  else if (later && f.op === 'not') cases = [[put(a, !yes)]]
  else if (later && f.op === 'iff') cases = yes ? [[put(imp(a, b), true), put(imp(b, a), true)]] : [[put(imp(a, b), false)], [put(imp(b, a), false)]]
  else if (f.op === 'not') cases = [[put(a, true)]]
  else if (f.op === 'and') cases = yes ? [[put(a, true), put(b, true)]] : [[put(a, false)], [put(b, false)]]
  else if (f.op === 'or') cases = yes ? [[put(a, true)], [put(b, true)]] : [[put(a, false), put(b, false)]]
  else if (f.op === 'imp') cases = yes ? [[put(a, false)], [put(b, true)]] : [[put(a, true), put(b, false)]]
  else cases = [[put(a, yes), put(b, true)], [put(a, !yes), put(b, false)]]
  expect(node.children, rule).toHaveLength(cases.length)
  // what is known already may be left out
  added.forEach((list, i) => {
    for (const l of list) expect(cases[i]!.some((c) => same(c.f, l.f) && c.yes === l.yes), rule).toBe(true)
  })
  for (const child of node.children) checkTableau(child, frame, here, next)
}

test.each(framed)('$id: random arguments agree with all small models, and every reason holds', (logic) => {
  const frame = logic.frame!
  const later = frame === 'intuitionistic'
  const small = [...smallModels(frame, ['p', 'q'], frame === 'k' || frame === 't' ? 2 : 3)]
  const seen = { valid: 0, invalid: 0, clash: 0, needless: 0, derived: 0, tableau: 0, large: 0 }
  for (let seed = 0; seed < 2500; seed++) {
    const request = randomArgument(seed, logic)
    const { premises, conclusion } = request
    const result = solve(request)
    const formulas = premises.map((p) => p.formula)
    try {
      expect(matches(schema.$defs.response!, result, schema.$defs)).toBe(true)
      expect(result.status).toMatch(/^(in)?valid$/)
      if (result.status === 'invalid') {
        seen.invalid++
        const model = reported(result.worlds!)
        if (model.sees.length > 2) seen.large++
        let met = 1
        for (const _ of model.sees) met = model.sees.reduce((all, set, w) => ((met >> w) & 1 ? all | set : all), met)
        expect(met).toBe(2 ** model.sees.length - 1)
        expect(fits[frame](model.sees)).toBe(true)
        expect(!later || lasting(model)).toBe(true)
        expect(refutes(model, formulas, conclusion, later)).toBe(true)
        const at = (name: string) => result.worlds!.names.indexOf(name)
        const checkValues = (n: Proof) => {
          for (const f of n.formulas) expect(n.rule === 'true').toBe(!!((where(f, model, later) >> at(n.worlds![0]!)) & 1))
          n.children.forEach(checkValues)
        }
        checkValues(result.proof!)
        continue
      }
      seen.valid++
      const goal: Formula = result.conflict ? { op: 'bottom' } : conclusion
      const used = result.conflict
        ? premises.filter((p) => result.conflict!.includes(p.id))
        : result.warnings.includes('tautological-conclusion')
          ? []
          : premises.filter((p) => !result.needless?.includes(p.id))
      expect(small.find((m) => refutes(m, used.map((p) => p.formula), goal, later))).toBeUndefined()
      if (result.conflict) seen.clash++
      if (used.length < premises.length) seen.needless++
      for (const p of used) {
        const rest = used.filter((o) => o !== p).map((o) => o.formula)
        expect(solve(argument(logic, rest, goal)).status).toBe('invalid')
      }
      if (result.proof!.rule === 'assumption') {
        seen.tableau++
        expect(result.proof!.formulas.length).toBeGreaterThan(0)
        checkTableau(result.proof!, frame)
      } else {
        seen.derived++
        expect(result.proof!.formulas).toEqual([goal])
        const checkDerivation = (n: Proof) => {
          if (n.rule === 'premise') return expect(n.formulas).toEqual([premises.find((p) => p.id === n.from[0])!.formula])
          expect(small.find((m) => refutes(m, n.children.map((c) => c.formulas[0]!), n.formulas[0]!, later)), n.rule).toBeUndefined()
          n.children.forEach(checkDerivation)
        }
        checkDerivation(result.proof!)
      }
    } catch (cause) {
      const text = [...formulas, conclusion].map((f) => syntax.print(f, modal)).join('; ')
      throw new Error(`seed ${seed}, ${text}: ${cause}`, { cause })
    }
  }
  const { large, ...common } = seen
  for (const [what, times] of Object.entries(common)) expect(times, what).toBeGreaterThan(50)
  expect(large).toBeGreaterThan(10)
})

const LOGICS = ['modal-k', 'modal-t', 'modal-s4', 'modal-s5'] as const
test.each<[string, string[], string, from: (typeof LOGICS)[number] | null]>([
  ['K', [], '□(p → q) → □p → □q', 'modal-k'],
  ['duality', ['¬◇¬p'], '□p', 'modal-k'],
  ['◇ over ∨', ['◇(p ∨ q)'], '◇p ∨ ◇q', 'modal-k'],
  ['□ over ∨', ['□(p ∨ q)'], '□p ∨ □q', null],
  ['◇ over ∧', ['◇p', '◇q'], '◇(p ∧ q)', null],
  ['D', ['□p'], '◇p', 'modal-t'],
  ['T', ['□p'], 'p', 'modal-t'],
  ['4', ['□p'], '□□p', 'modal-s4'],
  ['B', ['p'], '□◇p', 'modal-s5'],
  ['5', ['◇p'], '□◇p', 'modal-s5'],
  ['collapse', ['◇□p'], 'p', 'modal-s5'],
  ['necessitation is no premise rule', ['p'], '□p', null],
  ['McKinsey', ['□◇p'], '◇□p', null],
  ['S4 reduction', ['□◇□◇p'], '□◇p', 'modal-s4'],
])('%s', (_, premises, conclusion, from) => {
  for (const id of LOGICS) {
    const valid = from !== null && LOGICS.indexOf(id) >= LOGICS.indexOf(from)
    expect(solve(argument(named(id), premises.map(read), read(conclusion))).status, id).toBe(valid ? 'valid' : 'invalid')
  }
})

test.each<[string, string[], string, valid: boolean]>([
  ['excluded middle', [], 'p ∨ ¬p', false],
  ['its double negation', [], '¬¬(p ∨ ¬p)', true],
  ['double negation elimination', ['¬¬p'], 'p', false],
  ['double negation introduction', ['p'], '¬¬p', true],
  ['triple negation', ['¬¬¬p'], '¬p', true],
  ['Peirce', [], '((p → q) → p) → p', false],
  ['De Morgan for ∨', ['¬(p ∨ q)'], '¬p ∧ ¬q', true],
  ['De Morgan for ∧', ['¬(p ∧ q)'], '¬p ∨ ¬q', false],
  ['contraposition', ['p → q'], '¬q → ¬p', true],
  ['its converse', ['¬q → ¬p'], 'p → q', false],
  ['linearity', [], '(p → q) ∨ (q → p)', false],
  ['disjunctive syllogism', ['p ∨ q', '¬p'], 'q', true],
  ['explosion', ['p', '¬p'], 'q', true],
  ['Kreisel–Putnam', ['¬p → q ∨ r'], '(¬p → q) ∨ (¬p → r)', false],
])('intuitionistic: %s', (_, premises, conclusion, valid) => {
  const { status, warnings } = solve(argument(named('intuitionistic-propositional'), premises.map(read), read(conclusion)))
  expect(status).toBe(valid ? 'valid' : 'invalid')
  expect(warnings.includes('classically-valid')).toBe(!valid)
})

test('one classical world is preferred, and worlds do not take the letters of the argument', () => {
  const logic = named('intuitionistic-propositional')
  expect(solve(argument(logic, [read('w1 → p'), read('p')], read('w1'))).worlds).toEqual({ frame: 'intuitionistic', names: ['w2'], access: [[0, 0]], facts: [['p']] })
  expect(solve(argument(logic, [read('w1 → p'), read('p')], read('w1'))).warnings).toEqual(['affirming-consequent'])
})

test('a countermodel has no world that the first one cannot reach', () => {
  expect(solve(argument(modal, [read('p')], read('□□¬□p'))).worlds).toEqual({ frame: 'k', names: ['w1'], access: [[0, 0]], facts: [['p']] })
})

test('□ belongs to modal logic alone', () => {
  for (const { id, frame } of logics)
    expect(solve({ ...argument(modal, [], read('□p')), logic: id }).status).toBe(frame && frame !== 'intuitionistic' ? 'invalid' : 'error')
})

test('running out of time is unknown', () => {
  // each world chooses freely between two later ones, to a great depth
  let hard = read('p')
  for (let i = 0; i < 14; i++) hard = { op: 'and', args: [{ op: 'and', args: [{ op: 'diamond', args: [{ op: 'and', args: [hard, { op: 'atom', name: `a${i}` }] }] }, { op: 'diamond', args: [{ op: 'and', args: [hard, { op: 'not', args: [{ op: 'atom', name: `a${i}` }] }] }] }] }, { op: 'top' }] }
  const start = performance.now()
  const small = { ...LIMITS, ms: 1, nodes: 1e9 }
  expect(solve(argument(modal, [hard], read('q')), small)).toMatchObject({ status: 'unknown', warnings: ['limit-time'] })
  expect(performance.now() - start).toBeLessThan(5000)
})
