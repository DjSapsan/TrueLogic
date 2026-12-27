import { expect, test, vi } from 'vitest'
import { LIMITS, parts, type Formula } from '../../contract'
import { logics } from '../../engine/logics'
import { solve } from '../../engine/solve'
import { syntax } from '../../syntax'
import { check, key, MAX_LINES, proven, RULES, type Line, type OwnRule, type Rule } from './check'
import { align, remove } from './edit'
import { about, keep, pack, read as stored, related, unpack, type Saved } from './store'
import { Suggestions } from './suggest'

const logic = logics.find((l) => l.firstOrder)!
const read = (text: string): Formula => {
  const result = syntax.parse(text, logic)
  if (!result.ok) throw new Error(`${text}: ${result.code}`)
  return result.formula
}
const print = (f: Formula) => syntax.print(f, logic)
const classical = { classical: true, firstOrder: true }
const propositional = { classical: true, firstOrder: false }
const intuitionistic = { classical: false, firstOrder: false }

/** “depth formula rule 1,2”; lines count from 1. */
const proof = (...texts: string[]): Line[] =>
  texts.map((text) => {
    const [, depth, formula, rule, from] = /^(\d) (.+?) ([a-z-]+)(?: ([\d,]+))?$/.exec(text)!
    return { formula: read(formula!), rule: rule as Rule, from: from ? from.split(',').map((n) => +n - 1) : [], depth: +depth! }
  })
const premisesOf = (lines: Line[]) => lines.filter((l) => l.rule === 'premise').map((l) => l.formula)
const problems = (lines: Line[], terms = classical, premises = premisesOf(lines)) => check(lines, premises, terms).map((c) => c.problem)
const holds = (lines: Line[], terms = classical) => problems(lines, terms).every((p) => !p) && !!proven(lines, check(lines, premisesOf(lines), terms), lines.at(-1)!.formula, () => false)

const COMPLETE: [Rule, ...string[]][] = [
  ['and-intro', '0 p premise', '0 q premise', '0 q ∧ p and-intro 2,1'],
  ['and-elim', '0 p ∧ q premise', '0 q and-elim 1'],
  ['or-intro', '0 p premise', '0 q ∨ p or-intro 1'],
  ['or-elim', '0 p ∨ q premise', '1 p assume', '1 q ∨ p or-intro 2', '1 q assume', '1 q ∨ p or-intro 4', '0 q ∨ p or-elim 1,2,3,4,5'],
  ['imp-intro', '1 p assume', '2 q assume', '1 q → p imp-intro 2,1', '0 p → (q → p) imp-intro 1,3'],
  ['imp-intro', '1 p assume', '0 p → p imp-intro 1,1'],
  ['imp-elim', '0 p → q premise', '0 p premise', '0 q imp-elim 1,2'],
  ['not-intro', '0 p → q premise', '0 ¬q premise', '1 p assume', '1 q imp-elim 1,3', '1 ⊥ not-elim 4,2', '0 ¬p not-intro 3,5'],
  ['not-elim', '0 p premise', '0 ¬p premise', '0 ⊥ not-elim 1,2'],
  ['iff-intro', '0 p → q premise', '0 q → p premise', '0 p ↔ q iff-intro 1,2'],
  ['iff-elim', '0 p ↔ q premise', '0 q → p iff-elim 1'],
  ['top-intro', '0 ⊤ → p premise', '0 ⊤ top-intro', '0 p imp-elim 1,2'],
  ['ex-falso', '0 ⊥ premise', '0 r ex-falso 1'],
  ['double-negation', '1 ¬(p ∨ ¬p) assume', '2 p assume', '2 p ∨ ¬p or-intro 2', '2 ⊥ not-elim 3,1', '1 ¬p not-intro 2,4', '1 p ∨ ¬p or-intro 5', '1 ⊥ not-elim 6,1', '0 ¬¬(p ∨ ¬p) not-intro 1,7', '0 p ∨ ¬p double-negation 8'],
  ['modus-tollens', '0 p → q premise', '0 ¬q premise', '0 ¬p modus-tollens 1,2'],
  ['disjunctive-syllogism', '0 p ∨ q premise', '0 ¬q premise', '0 p disjunctive-syllogism 1,2'],
  ['forall-elim', '0 ∀x(Hx → Mx) premise', '0 Hs premise', '0 Hs → Ms forall-elim 1', '0 Ms imp-elim 3,2'],
  ['forall-intro', '0 ∀xFx premise', '0 Ga premise', '0 Fa forall-elim 1', '0 ∀yFy forall-intro 3'],
  ['exists-intro', '0 Raa premise', '0 ∃xRxa exists-intro 1'],
  ['exists-elim', '0 ∃x(Fx ∧ Gx) premise', '1 Fa ∧ Ga assume', '1 Fa and-elim 2', '1 ∃xFx exists-intro 3', '0 ∃xFx exists-elim 1,2,4'],
  ['eq-intro', '0 a = a eq-intro', '0 ∀x x = x forall-intro 1'],
  ['eq-symmetry', '0 a = b premise', '0 b = a eq-symmetry 1'],
  ['eq-elim', '0 a = b premise', '0 Raa premise', '0 Rab eq-elim 1,2'],
]
test.each(COMPLETE)('a proof with %s', (rule, ...lines) => {
  const all = proof(...lines)
  expect(problems(all)).toEqual(all.map(() => undefined))
  expect(holds(all)).toBe(true)
  expect(all.some((l) => l.rule === rule)).toBe(true)
})
test('every rule has a proof above', () =>
  expect(new Set([...COMPLETE.map(([rule]) => rule), 'premise', 'assume', 'own'])).toEqual(new Set(Object.keys(RULES))))

test.each<[string, string, ...string[]]>([
  ['scope', 'an ended subproof', '1 p assume', '0 p ∨ q or-intro 1'],
  ['scope', 'one case from the other', '0 p ∨ q premise', '1 p assume', '1 q assume', '1 p ∧ q and-intro 2,3'],
  ['scope', 'a subproof still open', '1 p assume', '1 p → p imp-intro 1,1'],
  ['scope', 'the end of an inner subproof', '1 p assume', '2 q assume', '0 p → q imp-intro 1,2'],
  ['scope', 'a premise as a subproof', '0 p premise', '0 p → p imp-intro 1,1'],
  ['step', 'affirming the consequent', '0 p → q premise', '0 q premise', '0 p imp-elim 1,2'],
  ['step', 'different ends of the cases', '0 p ∨ q premise', '1 p assume', '1 q assume', '0 p or-elim 1,2,2,3,3'],
  ['step', 'one case only', '0 p ∨ q premise', '1 p assume', '0 p or-elim 1,2,2,2,2'],
  ['step', 'negation without a contradiction', '1 p assume', '0 ¬p not-intro 1,1'],
  ['step', 'a line further down', '0 p and-elim 2', '0 p ∧ q and-elim 1'],
  ['step', 'a depth out of nowhere', '2 p assume'],
  ['step', 'a rule that does not exist', '0 p nonsense'],
  ['step', 'anything but ⊤ from nothing', '0 p top-intro'],
  ['arbitrary', 'a name from a premise', '0 Fa premise', '0 ∀xFx forall-intro 1'],
  ['arbitrary', 'a name from an open assumption', '1 Fa assume', '1 ∀xFx forall-intro 1'],
  ['arbitrary', 'a name left in the formula', '0 ∀xRxx premise', '0 Raa forall-elim 1', '0 ∀xRxa forall-intro 2'],
  ['arbitrary', 'a witness left in the conclusion', '0 ∃xFx premise', '1 Fa assume', '0 Fa exists-elim 1,2,2'],
  ['arbitrary', 'a witness known from a premise', '0 ∃xFx premise', '0 Ga premise', '1 Fa assume', '1 Fa ∧ Ga and-intro 3,2', '1 ∃x(Fx ∧ Gx) exists-intro 4', '0 ∃x(Fx ∧ Gx) exists-elim 1,3,5'],
  ['arbitrary', 'a witness left in the existential formula', '0 ∀y∃xRxy premise', '0 ∃xRxa forall-elim 1', '1 Raa assume', '1 ∃xRxx exists-intro 3', '0 ∃xRxx exists-elim 2,3,4'],
  ['step', 'a variable caught by another quantifier', '0 ∀x∃yRxy premise', '0 ∃yRay forall-elim 1', '0 ∃y∃yRyy exists-intro 2'],
  ['formula', 'a free variable', '0 ∀xFx premise', '0 Fx forall-elim 1'],
  ['formula', 'another number of places', '0 ⊥ premise', '0 Fa ex-falso 1', '0 Fab ex-falso 1'],
])('%s: refuses %s', (problem, _, ...lines) => {
  const all = proof(...lines)
  expect(problems(all).filter(Boolean)).toContain(problem)
  expect(proven(all, check(all, premisesOf(all), classical), all.at(-1)!.formula, () => true)).toBeNull()
})

test('what a logic lacks is refused', () => {
  const all = proof('0 ¬¬p premise', '0 p double-negation 1')
  expect(problems(all, intuitionistic)).toEqual([undefined, 'logic'])
  expect(problems(proof('0 Fa premise'), propositional)).toEqual(['formula'])
})

test('a lost premise takes down what rests on it, and nothing else', () => {
  const all = proof('0 p → q premise', '0 p premise', '0 r premise', '0 q imp-elim 1,2', '0 q ∨ r or-intro 4', '0 r ∨ q or-intro 3')
  const now = ['r', 'p → q', 's'].map(read)
  const lines = align(all, now)
  expect(lines.map((l) => print(l.formula))).toEqual(['r', 'p → q', 's', 'p', 'q', 'q ∨ r', 'r ∨ q'])
  expect(problems(lines, classical, now)).toEqual([undefined, undefined, undefined, 'premise', 'source', 'source', undefined])
  expect(align(lines, premisesOf(all))).toEqual(all)
})

test('a line goes with all that depends on it', () => {
  const all = proof('0 p ∧ q premise', '0 p and-elim 1', '1 r assume', '1 p ∧ r and-intro 2,3', '0 r → p ∧ r imp-intro 3,4', '0 q and-elim 1', '0 q ∨ p or-intro 6')
  const left = (at: number) => remove(all, at).map((l) => print(l.formula))
  expect(left(2)).toEqual(['p ∧ q', 'p', 'q', 'q ∨ p'])
  expect(left(1)).toEqual(['p ∧ q', 'r', 'q', 'q ∨ p'])
  expect(remove(all, 1).at(-1)!.from).toEqual([2])
  expect(problems(remove(all, 1))).toEqual([undefined, undefined, undefined, undefined])
})

const own = (name: string, conclusion: string, ...premises: string[]): OwnRule => ({ name, premises: premises.map(read), conclusion: read(conclusion) })

test('own rules are applied to any formulas, and a proof names those it rests on', () => {
  const bad = own('guess', 'p', 'p → q', 'q')
  const premises = ['Fa ∧ r → ¬s', '¬s'].map(read)
  const s = { lines: align([], premises), premises, goal: read('Fa'), terms: classical, own: [bad], depth: 0, chosen: [1, 0] }
  const [step] = new Suggestions({ ...s, checked: check(s.lines, premises, classical) }).steps().filter((l) => l.rule === 'own')
  expect(step).toMatchObject({ formula: read('Fa ∧ r'), from: [0, 1], own: bad })
  const lines = [...s.lines, step!, ...proof('0 Fa and-elim 3')]
  const checked = check(lines, premises, classical)
  expect(proven(lines, checked, s.goal, () => false)).toEqual([bad])
  expect(proven(lines, checked, s.goal, () => true)).toEqual([])
  expect(check([...s.lines, { ...step!, formula: read('r') }], premises, classical).at(-1)!.problem).toBe('step')
  const absorbed = own('excluded middle', 'p ∨ ¬p')
  expect(problems([{ formula: read('Fa ∨ ¬Fa'), rule: 'own', from: [], depth: 0, own: absorbed }])).toEqual([undefined])
  expect(problems([{ formula: read('Fa ∨ ¬Fb'), rule: 'own', from: [], depth: 0, own: absorbed }])).toEqual(['step'])
})

test('stored proofs are read as untrusted', () => {
  const lines = proof('0 p premise', '0 p ∨ q or-intro 1')
  const saved: Saved = { logic: logic.id, premises: [read('p')], conclusion: read('p ∨ q'), lines }
  const none: Saved = { ...saved, conclusion: null }
  expect(unpack(pack([saved, none]))).toEqual([saved, none])
  let deep = read('p')
  for (let i = 0; i < LIMITS.depth; i++) deep = { op: 'not', args: [deep] }
  for (const bad of [{ lines: [{ ...lines[0], from: ['1'] }] }, { lines: [{ ...lines[0], more: 1 }] }, { premises: ['p'] }, { lines: [{ ...lines[0], formula: deep }] }])
    expect(unpack(pack([{ ...saved, ...bad } as unknown as Saved, none]))).toEqual([none])
  for (const text of [null, '', '{', '{}', '[1]']) expect(unpack(text)).toEqual([])
  for (const line of [{ from: [-1] }, { from: [0.5] }, { from: [7] }, { rule: 'constructor' }, { depth: -1 }, { depth: 0.5 }, { rule: 'own' }])
    expect(check([lines[0]!, { ...lines[1]!, ...line } as Line], saved.premises, classical)[1]!.problem).toBe('step')
})

test('what is stored outlasts a long proof and other premises', async () => {
  const storage = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) })
  const rule = { at: 1, ...own('x', 'p', 'p') }
  storage.set('truelogic.rules', JSON.stringify({ v: 1, items: [rule, { ...rule, conclusion: read('q') }] }))
  const { shared } = await import('./shared.svelte')
  expect(shared.rules.map((r) => r.name)).toEqual(['x'])

  const small: Saved = { logic: logic.id, premises: [read('q')], conclusion: null, lines: proof('0 q premise', '0 q ∧ q and-intro 1,1') }
  const long = align([...proof('0 p premise'), ...Array.from({ length: MAX_LINES - 1 }, () => proof('0 p ∧ p and-intro 1,1')[0]!)], ['p', 'r'].map(read))
  expect(long).toHaveLength(MAX_LINES + 1)
  expect(keep(small) && keep({ ...small, premises: ['p', 'r'].map(read), lines: long })).toBe(true)
  expect(stored().map((s) => s.lines.length)).toEqual([MAX_LINES + 1, 2])

  const shown = (...premises: string[]) => {
    shared.open({ logic: logic.id, premises: premises.map(read), conclusion: null })
    return shared.lines.map((l) => print(l.formula))
  }
  expect(shown('q', 's')).toEqual(['q', 's', 'q ∧ q'])
  expect(shown('s', 'q')).toEqual(['s', 'q', 'q ∧ q'])
  expect(shown('s', 'q', 's')).toEqual(['s', 'q', 's', 'q ∧ q'])
  vi.unstubAllGlobals()
})

test('a proof follows the edits of its argument, not another argument', () => {
  const argument = (conclusion: string, ...premises: string[]) => ({ logic: logic.id, premises: premises.map(read), conclusion: read(conclusion) })
  const a = argument('q', 'p → q', 'p')
  expect(about(a)).toBe(about(argument('q', 'p', 'p → q')))
  expect(related(a, argument('q', 'p → q', 'r'))).toBe(true)
  expect(related(a, argument('p', 'p → q', 'p'))).toBe(true)
  expect(related(a, argument('q', 'r → q', 'r'))).toBe(false)
  expect(related(a, argument('p', 'p → q', 'r'))).toBe(false)
  expect(related(argument('p ∨ ¬p'), argument('q'))).toBe(false)
})

function mulberry32(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n)
  }
}

// Oracles: whether `f` holds wherever all of `given` do.
type Follows = (given: Formula[], f: Formula) => boolean
/** Statements p, q, r in a world of a Kripke model; later worlds know at least as much. */
function kripke(worlds: number[][]): Follows {
  const upward = worlds.map((_, w) => worlds.flatMap((_, v) => (v === w || worlds[w]!.includes(v) ? v : [])))
  const sets = Array.from({ length: 2 ** worlds.length }, (_, set) => set).filter((set) => upward.every((up, w) => !((set >> w) & 1) || up.every((v) => (set >> v) & 1)))
  const models = sets.flatMap((p) => sets.flatMap((q) => sets.map((r) => ({ p, q, r }) as Record<string, number>)))
  const all = 2 ** worlds.length - 1
  const box = (set: number) => upward.reduce((found, up, w) => (up.every((v) => (set >> v) & 1) ? found | (1 << w) : found), 0)
  const value = (f: Formula, m: Record<string, number>): number => {
    if (f.op === 'atom') return m[f.name]!
    if (f.op === 'top' || f.op === 'bottom') return f.op === 'top' ? all : 0
    const [a, b] = parts(f).map((g) => value(g, m)) as [number, number]
    return { not: () => box(all & ~a), and: () => a & b, or: () => a | b, imp: () => box((all & ~a) | b), iff: () => box((all & ~(a ^ b))) }[f.op as 'and']()
  }
  return (given, f) => models.every((m) => (given.reduce((set, g) => set & value(g, m), all) & ~value(f, m)) === 0)
}
const point = kripke([[]])
const shapes = [kripke([[1, 2], [], []]), kripke([[1, 2], [2], []])]
const engine: Follows = (given, conclusion) =>
  solve({ v: 1, id: '', logic: logic.id, premises: given.map((formula, i) => ({ id: `${i}`, formula })), conclusion }, { ...LIMITS, ms: 100 }).status !== 'invalid'

const CASES: [string, typeof classical, Follows, number][] = [
  ['classical', propositional, point, 80],
  ['intuitionistic', intuitionistic, (given, f) => shapes.every((follows) => follows(given, f)), 60],
  ['first-order', classical, engine, 70],
]
test.each(CASES)('%s: whatever is accepted follows from what it depends on', (_, terms, follows, total) => {
  const used = new Set<Rule>()
  let [suggested, lucky] = [0, 0]
  for (let seed = 0; seed < total; seed++) {
    const below = mulberry32(seed)
    const pick = <T>(items: T[]) => items[below(items.length)]!
    const random = (depth: number, bound: string[] = []): Formula => {
      const term = () => (bound.length && below(3) ? pick(bound) : pick(['a', 'b']))
      if (!depth || !below(5)) return read(terms.firstOrder && below(6) ? pick([`F(${term()})`, `G(${term()})`, `R(${term()}, ${term()})`, `${term()} = ${term()}`]) : pick(['p', 'q', 'r', 'p', 'q', '⊥', '⊤']))
      if (terms.firstOrder && !below(3)) {
        const name = 'xyz'[bound.length]!
        return { op: pick(['forall', 'exists'] as const), args: [{ op: 'var', name }, random(depth - 1, [...bound, name])] }
      }
      return below(4) ? { op: pick(['and', 'or', 'imp', 'iff'] as const), args: [random(depth - 1, bound), random(depth - 1, bound)] } : { op: 'not', args: [random(depth - 1, bound)] }
    }
    const premises = Array.from({ length: 1 + below(3) }, () => random(2)).flatMap((f) => {
      // something that goes well with it
      const [a, b] = parts(f) as [Formula, Formula]
      const no = (g: Formula): Formula => ({ op: 'not', args: [g] })
      if (f.op === 'imp') return [f, pick([a, no(b), { op: 'imp', args: [b, a] } as Formula])]
      return [f, f.op === 'or' ? no(pick([a, b])) : no(f)]
    })
    const goal = random(2)
    let lines = align([], premises)
    let depth = 0
    const sound = (all: Line[]) => {
      const last = check(all, premises, terms).at(-1)!
      if (last.problem) return false
      const { formula, rule } = all.at(-1)!
      if (!follows(last.needs.map((n) => all[n]!.formula), formula)) throw new Error(`seed ${seed}: ${rule} gave ${print(formula)} in\n${all.map((l, i) => `${i} ${'| '.repeat(l.depth)}${print(l.formula)} ${l.rule} ${l.from}`).join('\n')}`)
      return true
    }
    for (let turn = 0; turn < 14; turn++) {
      // anything at all, which the checker mostly has to refuse
      for (let i = 0; i < 40; i++) {
        const rule = pick(Object.keys(RULES).filter((r) => r !== 'own' && r !== 'assume') as Rule[])
        const from = Array.from({ length: RULES[rule] }, () => below(lines.length))
        const cited = from.flatMap((n) => [lines[n]!.formula, ...parts(lines[n]!.formula)])
        const line = { rule, from, depth: below(depth + 1), formula: pick([...cited, random(1), { op: 'imp', args: [pick([...cited, goal]), pick([...cited, goal])] } as Formula]) }
        if (sound([...lines, line])) lucky++
      }
      const checked = check(lines, premises, terms)
      const chosen = [...new Set(Array.from({ length: below(3) }, () => below(lines.length)))].filter((n) => !checked[n]!.problem)
      const suggestions = new Suggestions({ lines, checked, premises, goal, terms, own: [], depth, chosen })
      const steps = suggestions.steps()
      for (const line of steps) {
        used.add(line.rule)
        suggested++
        expect(sound([...lines, line]), line.rule).toBe(true)
      }
      const next = steps.length && below(4) ? pick(steps) : below(3) ? suggestions.assumptions()[below(3)]?.line : undefined
      if (next) lines = [...lines, next]
      else if (depth) depth--
      if (next) depth = next.depth
    }
  }
  expect(lucky).toBeGreaterThan(20)
  expect(suggested).toBeGreaterThan(total * 10)
  const missing = Object.keys(RULES).filter((r) => !used.has(r as Rule) && !['premise', 'assume', 'own'].includes(r) && terms.firstOrder === /^(forall|exists|eq)/.test(r))
  expect(missing).toEqual(terms.classical ? [] : ['double-negation'])
})

test('suggestions suffice for proofs by cases and by a witness', () => {
  const run = (premises: string[], goal: string, ...moves: (string | [number[], string] | 'end')[]) => {
    const given = premises.map(read)
    let lines = align([], given)
    let depth = 0
    for (const move of moves) {
      if (move === 'end') {
        depth--
        continue
      }
      const [chosen, wanted] = typeof move === 'string' ? [[], move] : [move[0].map((n) => n - 1), move[1]]
      const s = new Suggestions({ lines, checked: check(lines, given, classical), premises: given, goal: read(goal), terms: classical, own: [], depth, chosen })
      const all = [...s.steps(), ...s.assumptions().map((a) => a.line)]
      const line = all.find((l) => key(l.formula) === key(read(wanted)))
      if (!line) throw new Error(`${wanted} not among ${all.map((l) => print(l.formula)).join('; ')}`)
      lines = [...lines, line]
      depth = line.depth
    }
    return proven(lines, check(lines, given, classical), read(goal), () => false)
  }
  expect(run(['p ∨ q', 'p → r', 'q → r'], 'r', 'p', [[2, 4], 'r'], 'q', [[3, 6], 'r'], 'r')).toEqual([])
  expect(run(['p ∨ q', 'p → r', 'q → r'], 'r', 'p', [[2, 4], 'r'], 'end', [[1], 'q'], [[3, 6], 'r'], 'end', 'r')).toEqual([])
  expect(run(['∃x(Fx ∧ Gx)'], '∃xFx', [[1], 'Fa ∧ Ga'], [[2], 'Fa'], [[3], '∃xFx'], '∃xFx')).toEqual([])
  expect(run(['∀x(Fx → Gx)', '∀xFx'], '∀xGx', [[1], 'Fa → Ga'], [[2], 'Fa'], [[3, 4], 'Ga'], [[5], '∀xGx'])).toEqual([])
  expect(run([], 'p → p', 'p', 'p → p')).toEqual([])
  // the chosen end of a subproof counts, also if it looks like what the rule starts from or others came after it
  expect(run(['p ∨ q'], 'q ∨ p', 'p', [[2], 'q ∨ p'], 'q', [[4], 'q ∨ p'], [[5], 'q ∨ p'])).toEqual([])
  expect(run(['∃x(Fx ∧ Gx)'], '∃xFx', 'Fa ∧ Ga', [[2], 'Fa'], [[3], '∃xFx'], [[2], 'Ga'], [[5], '∃xGx'], [[4, 6], '∃xFx ∧ ∃xGx'], [[4], '∃xFx'])).toEqual([])
  expect(run(['⊤ → p'], 'p', '⊤', [[1, 2], 'p'])).toEqual([])
})

test('many quantifiers do not make too many suggestions', () => {
  const names = 'xyzvw'.split('').flatMap((v) => [v, `${v}1`, `${v}2`])
  const premises = [read(`${names.map((v) => `∀${v}`).join('')}${names.map((v) => `F(${v})`).reduce((all, f) => `(${all} ∧ ${f})`)}`), read('R(a, b)'), read('R(c, d)')]
  const lines = align([], premises)
  const { pool } = new Suggestions({ lines, checked: check(lines, premises, classical), premises, goal: premises[1]!, terms: classical, own: [], depth: 0, chosen: [] })
  expect(pool).toHaveLength(60)
})
