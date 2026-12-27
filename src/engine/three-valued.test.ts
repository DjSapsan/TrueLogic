import { expect, test } from 'vitest'
import { LIMITS, matches, parts, schema, type Formula, type Logic, type Proof, type Request, type TruthValue } from '../contract'
import { logics } from './logics'
import { solve } from './solve'

const atom = (name: string): Formula => ({ op: 'atom', name })
const not = (a: Formula): Formula => ({ op: 'not', args: [a] })
const bin = (op: 'and' | 'or' | 'imp' | 'iff', a: Formula, b: Formula): Formula => ({ op, args: [a, b] })
const [p, q, r] = ['p', 'q', 'r'].map(atom) as [Formula, Formula, Formula]
const K3 = logics.find((l) => l.id === 'k3-propositional')!
const LP = logics.find((l) => l.id === 'lp-propositional')!
const argument = (logic: Logic, premises: Formula[], conclusion: Formula): Request => ({
  v: 1,
  id: 'x',
  logic: logic.id,
  premises: premises.map((formula, i) => ({ id: `${i}`, formula })),
  conclusion,
})

// Oracle: says of a statement, apart from each other, whether it is told true and whether it is told false.
type Told = [yes: boolean, no: boolean]
const TOLD = new Map<TruthValue, Told>([[true, [true, false]], [false, [false, true]], ['neither', [false, false]], ['both', [true, true]]])
type Row = Record<string, Told>
function told(f: Formula, row: Row): Told {
  if (f.op === 'atom') return row[f.name]!
  if (f.op === 'top') return [true, false]
  if (f.op === 'bottom') return [false, true]
  const [a, b] = parts(f).map((g) => told(g, row)) as [Told, Told]
  if (f.op === 'not') return [a[1], a[0]]
  if (f.op === 'and') return [a[0] && b[0], a[1] || b[1]]
  if (f.op === 'or') return [a[0] || b[0], a[1] && b[1]]
  if (f.op === 'imp') return [a[1] || b[0], a[0] && b[1]]
  return [(a[0] && b[0]) || (a[1] && b[1]), (a[0] && b[1]) || (a[1] && b[0])]
}
const names = ['p', 'q', 'r']
const rowsOf = (values: TruthValue[]) =>
  names.reduce<Row[]>((rows, name) => rows.flatMap((row) => values.map((v) => ({ ...row, [name]: TOLD.get(v)! }))), [{}])
const yes = (f: Formula, row: Row) => told(f, row)[0]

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
    if (size < 2) return below(15) ? atom(names[below(3)]!) : { op: below(2) ? 'top' : 'bottom' }
    if (!below(3)) return not(formula(size - 1))
    const left = 1 + below(size - 1)
    return bin((['and', 'or', 'imp', 'iff'] as const)[below(4)]!, formula(left), formula(size - left))
  }
  return argument(logic, Array.from({ length: below(4) }, () => formula(1 + below(8))), formula(1 + below(8)))
}

function checkDerivation(node: Proof, premises: Request['premises'], rows: Row[]) {
  const [formula] = node.formulas as [Formula]
  if (node.rule === 'premise') return expect(formula).toEqual(premises.find((x) => x.id === node.from[0])!.formula)
  for (const row of rows) if (node.children.every((c) => yes(c.formulas[0]!, row))) expect(yes(formula, row), node.rule).toBe(true)
  for (const child of node.children) checkDerivation(child, premises, rows)
}
/** On every branch the cases must cover all rows still possible, and at the end none may be left. */
function checkTableau(node: Proof, rows: Row[], lines = new Set<string>()) {
  for (const line of node.from) expect(lines).toContain(line)
  const fits = (n: Proof, row: Row) => n.formulas.every((f, i) => yes(f, row) === n.signs![i])
  const left = rows.filter((row) => fits(node, row))
  if (node.closed) return expect(left).toEqual([])
  expect(node.children.length).toBeGreaterThan(0)
  for (const row of left) expect(node.children.some((c) => c.closed || fits(c, row)), node.children[0]!.rule).toBe(true)
  for (const child of node.children) checkTableau(child, left, new Set([...lines, ...node.ids!]))
}
function checkValues(node: Proof, row: Row) {
  const value = [...TOLD.keys()].find((v) => `${v}` === node.rule)!
  for (const f of node.formulas) expect(TOLD.get(value)).toEqual(told(f, row))
  for (const child of node.children) checkValues(child, row)
}

test.each([K3, LP])('$id agrees with truth tables on random arguments, and every reason holds', (logic) => {
  const rows = rowsOf([true, logic.middle!, false])
  const classical = rowsOf([true, false])
  const seen = { valid: 0, invalid: 0, clash: 0, differs: 0, derived: 0, tableau: 0 }
  for (let seed = 0; seed < 4000; seed++) {
    const request = randomArgument(seed, logic)
    const { premises, conclusion } = request
    const result = solve(request)
    try {
      const counter = (all: Row[], from = premises, goal: Formula = conclusion) =>
        all.filter((row) => from.every((x) => yes(x.formula, row)) && !yes(goal, row))
      const follows = !counter(rows).length
      expect(result.status).toBe(follows ? 'valid' : 'invalid')
      expect(matches(schema.$defs.response!, result, schema.$defs)).toBe(true)
      const { heads, columns } = result.table!
      const atoms = heads.length - premises.length - 1
      expect(columns[0]!.length).toBe(3 ** atoms)
      for (let i = 0; i < columns[0]!.length; i++) {
        const value = (letter: string) => TOLD.get({ T: true, F: false, N: 'neither', B: 'both' }[letter] as TruthValue)!
        const row = Object.fromEntries(heads.slice(0, atoms).map((f, j) => [(f as { name: string }).name, value(columns[j]![i]!)]))
        heads.forEach((f, j) => expect(value(columns[j]![i]!)).toEqual(told(f, row)))
      }
      if (!follows) {
        seen.invalid++
        const differs = !counter(classical).length
        if (differs) seen.differs++
        expect(result.warnings.includes('classically-valid')).toBe(differs)
        const row = Object.fromEntries(Object.entries(result.countermodel!).map(([name, v]) => [name, TOLD.get(v)!]))
        expect(counter([row])).toHaveLength(1)
        if (!differs) for (const v of Object.values(result.countermodel!)) expect(typeof v).toBe('boolean')
        for (const child of result.proof!.children) checkValues(child, row)
        continue
      }
      seen.valid++
      const bottom: Formula = { op: 'bottom' }
      const goal = result.conflict ? bottom : conclusion
      const used = result.conflict
        ? premises.filter((x) => result.conflict!.includes(x.id))
        : result.warnings.includes('tautological-conclusion')
          ? []
          : premises.filter((x) => !result.needless?.includes(x.id))
      expect(!!result.conflict).toBe(!counter(rows, premises, bottom).length)
      expect(counter(rows, used, goal)).toEqual([])
      for (const x of used) expect(counter(rows, used.filter((o) => o !== x), goal)).not.toEqual([])
      if (result.conflict) seen.clash++
      if (result.proof!.rule === 'assumption') {
        seen.tableau++
        checkTableau(result.proof!, rows)
      } else {
        seen.derived++
        expect(result.proof!.formulas).toEqual([goal])
        checkDerivation(result.proof!, premises, rows)
      }
    } catch (cause) {
      throw new Error(`seed ${seed}: ${cause}`, { cause })
    }
  }
  for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(100)
})

test.each<[string, Formula[], Formula, k3: boolean, lp: boolean]>([
  ['excluded middle', [], bin('or', p, not(p)), false, true],
  ['identity', [], bin('imp', p, p), false, true],
  ['explosion', [p, not(p)], q, true, false],
  ['modus ponens', [bin('imp', p, q), p], q, true, false],
  ['modus tollens', [bin('imp', p, q), not(q)], not(p), true, false],
  ['disjunctive syllogism', [bin('or', p, q), not(p)], q, true, false],
  ['hypothetical syllogism', [bin('imp', p, q), bin('imp', q, r)], bin('imp', p, r), true, false],
  ['a law from a premise', [p], bin('or', q, not(q)), false, true],
  ['simplification', [bin('and', p, q)], p, true, true],
  ['De Morgan', [not(bin('or', p, q))], bin('and', not(p), not(q)), true, true],
])('%s', (_, premises, conclusion, k3, lp) => {
  for (const [logic, valid] of [[K3, k3], [LP, lp]] as const) {
    const { status, warnings } = solve(argument(logic, premises, conclusion))
    expect(status, logic.id).toBe(valid ? 'valid' : 'invalid')
    expect(warnings.includes('classically-valid')).toBe(!valid)
  }
})

test('countermodels use the third value', () => {
  expect(solve(argument(K3, [], bin('or', p, not(p)))).countermodel).toEqual({ p: 'neither' })
  expect(solve(argument(LP, [p, not(p)], q)).countermodel).toEqual({ p: 'both', q: false })
})

test('more atoms than a table allows are left to the tableau, and too little time is unknown', () => {
  const many = Array.from({ length: LIMITS.exact3 + 5 }, (_, i) => atom(`a${i}`))
  const all = many.reduce((a, b) => bin('and', a, b))
  for (const logic of [K3, LP]) {
    const result = solve(argument(logic, many, all))
    expect(result.status).toBe('valid')
    expect(result.table).toBeUndefined()
    expect(solve(argument(logic, many.slice(1), all)).status).toBe('invalid')
  }
  const parity = (list: Formula[]) => list.reduce((a, b) => bin('iff', a, b))
  const start = performance.now()
  expect(solve(argument(LP, many, bin('iff', parity(many), parity(many.toReversed()))), { ...LIMITS, ms: 30 }).status).not.toBe('invalid')
  expect(performance.now() - start).toBeLessThan(500)
})

test('the classical question is settled with many atoms too, and a classical countermodel comes first', () => {
  const parity = (list: Formula[]) => list.reduce((a, b) => bin('iff', a, b))
  for (const count of [12, 18]) {
    const many = Array.from({ length: count }, (_, i) => atom(`a${i}`))
    const [there, back] = [parity(many), parity(many.toReversed())]
    expect(solve(argument(K3, [], bin('iff', there, back)))).toMatchObject({ status: 'invalid', warnings: ['classically-valid'] })
    expect(solve(argument(LP, [there, not(back)], q))).toMatchObject({ status: 'invalid', warnings: ['classically-valid'] })
    const { status, warnings, countermodel } = solve(argument(LP, [there, back], q))
    expect([status, warnings]).toEqual(['invalid', []])
    for (const v of Object.values(countermodel!)) expect(typeof v).toBe('boolean')
  }
})

test('running out of time ends in time', () => {
  const parity = (list: Formula[]) => list.reduce((a, b) => bin('iff', a, b))
  const many = Array.from({ length: 24 }, (_, i) => atom(`a${i}`))
  const start = performance.now()
  expect(solve(argument(K3, [parity(many)], parity(many.toReversed())), { ...LIMITS, ms: 300 }).status).toBe('unknown')
  expect(performance.now() - start).toBeLessThan(600)
})

test('there are no predicates', () => {
  const Fa: Formula = { op: 'pred', name: 'F', args: [{ op: 'const', name: 'a' }] }
  for (const logic of [K3, LP]) expect(solve(argument(logic, [], Fa))).toMatchObject({ status: 'error', error: 'bad-request' })
})
