import { expect, test } from 'vitest'
import { isRequest, LIMITS, matches, parts, schema, type Formula, type Proof, type Request, type Response } from '../contract'
import { logics } from './logics'
import { solve } from './solve'

const atom = (name: string): Formula => ({ op: 'atom', name })
const not = (a: Formula): Formula => ({ op: 'not', args: [a] })
const bin = (op: 'and' | 'or' | 'imp' | 'iff', a: Formula, b: Formula): Formula => ({ op, args: [a, b] })
const [p, q, r, w] = ['p', 'q', 'r', 'w'].map(atom) as [Formula, Formula, Formula, Formula]

const argument = (premises: Formula[], conclusion: Formula): Request => ({
  v: 1,
  id: 'x',
  logic: 'classical-propositional',
  premises: premises.map((formula, i) => ({ id: `${i}`, formula })),
  conclusion,
})
const answer = (rest: Partial<Response>) => ({ v: 1, id: 'x', warnings: [], ...rest })

// Truth-table oracle: a formula is a 32-bit column, one bit per row of a table over five atoms.
const names = ['p', 'p2', 'p10', 'q', 'r1'] // in natural order
const columns = [0xaaaaaaaa, 0xcccccccc, 0xf0f0f0f0, 0xff00ff00, 0xffff0000]
function column(f: Formula): number {
  if (f.op === 'atom') return columns[names.indexOf(f.name)]!
  if (!('args' in f)) return f.op === 'top' ? -1 : 0
  if (f.op === 'not') return ~column(f.args[0])
  const [a, b] = parts(f).map(column) as [number, number]
  return { and: a & b, or: a | b, imp: ~a | b, iff: ~(a ^ b) }[f.op as 'and']
}
const counterRows = (x: Request) => x.premises.reduce((rows, p) => rows & column(p.formula), ~column(x.conclusion))

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
  }
}

function randomArgument(seed: number): Request {
  const random = mulberry32(seed)
  const below = (n: number) => Math.floor(random() * n)
  const atoms = 1 + below(names.length)
  const formula = (size: number): Formula => {
    if (size < 2) return below(12) ? atom(names[below(atoms)]!) : { op: below(2) ? 'top' : 'bottom' }
    if (!below(4)) return not(formula(size - 1))
    const left = 1 + below(size - 1)
    return bin((['and', 'or', 'imp', 'iff'] as const)[below(4)]!, formula(left), formula(size - left))
  }
  return argument(Array.from({ length: below(5) }, () => formula(1 + below(9))), formula(1 + below(9)))
}

const both = (premises: Request['premises']) => premises.reduce((rows, p) => rows & column(p.formula), -1)

/** Every step must follow from what it cites, judged by the oracle. */
function checkDerivation(node: Proof, premises: Request['premises']) {
  const [formula] = node.formulas
  if (node.rule === 'premise') {
    expect(formula).toEqual(premises.find((p) => p.id === node.from[0])!.formula)
    return
  }
  const cited = node.children.reduce((rows, c) => rows & column(c.formulas[0]!), -1)
  expect(cited & ~column(formula!), node.rule).toBe(0)
  for (const child of node.children) checkDerivation(child, premises)
}

/** On every branch the cases must cover all rows still possible, and at the end none may be left. */
function checkTableau(node: Proof, possible = -1, lines = new Set<string>()) {
  for (const line of node.from) expect(lines).toContain(line)
  const here = new Set([...lines, ...node.ids!])
  const rows = node.formulas.reduce((r, f) => r & column(f), possible)
  if (node.closed) return expect(rows).toBe(0)
  expect(node.children.length).toBeGreaterThan(0)
  const covered = node.children.reduce((r, c) => r | c.formulas.reduce((x, f) => x & column(f), -1), 0)
  expect(rows & ~covered).toBe(0)
  expect(node.children.map((c) => c.rule)).not.toContain('not-true')
  for (const child of node.children) checkTableau(child, rows, here)
}

function checkValues(node: Proof, row: number) {
  for (const f of node.formulas) expect(node.rule).toBe(`${((column(f) >>> row) & 1) === 1}`)
  for (const child of node.children) checkValues(child, row)
}

function checkTable({ heads, columns }: NonNullable<Response['table']>) {
  const atoms = heads.flatMap((f, i) => (f.op === 'atom' && heads.findIndex((h) => h === f) === i ? [[f.name, i] as const] : []))
  for (let r = 0; r < columns[0]!.length; r++) {
    const row = atoms.reduce((n, [name, i]) => n | (columns[i]![r] === 'T' ? 1 << names.indexOf(name) : 0), 0)
    heads.forEach((f, i) => expect(columns[i]![r]).toBe((column(f) >>> row) & 1 ? 'T' : 'F'))
  }
}

test('agrees with truth tables on random arguments, and every reason holds', () => {
  const total = 20_000
  const seen = { valid: 0, invalid: 0, clash: 0, needless: 0, derived: 0, tableau: 0 }
  for (let seed = 0; seed < total; seed++) {
    const request = randomArgument(seed)
    const { premises, conclusion } = request
    const result = solve(request)
    const { proof, conflict, needless, countermodel } = result
    try {
      const rows = counterRows(request)
      expect(result.status).toBe(rows === 0 ? 'valid' : 'invalid')
      if (seed % 10 === 0) {
        expect(matches(schema.$defs.response!, result, schema.$defs)).toBe(true)
        checkTable(result.table!)
      }
      if (rows !== 0) {
        seen.invalid++
        const used = names.filter((n) => JSON.stringify(request).includes(`"${n}"`))
        expect(Object.keys(countermodel!)).toEqual(used)
        const row = names.reduce((bits, n, i) => bits | (countermodel![n] ? 1 << i : 0), 0)
        expect((rows >>> row) & 1).toBe(1)
        for (const child of proof!.children) checkValues(child, row)
        continue
      }
      seen.valid++
      const pick = (ids: string[]) => premises.filter((p) => ids.includes(p.id))
      const without = (kept: Request['premises'], p: Request['premises'][number]) => kept.filter((o) => o !== p)
      if (both(premises) === 0) {
        seen.clash++
        const clash = pick(conflict!)
        expect(result.warnings).toEqual(['inconsistent-premises'])
        expect(both(clash)).toBe(0)
        for (const p of clash) expect(both(without(clash, p))).not.toBe(0)
      } else {
        const alone = premises.length && ~column(conclusion) === 0
        expect(result.warnings).toEqual(alone ? ['tautological-conclusion'] : needless ? ['needless-premises'] : [])
        const needed = alone ? [] : premises.filter((p) => !needless?.includes(p.id))
        expect(both(needed) & ~column(conclusion)).toBe(0)
        for (const p of needed) expect(both(without(needed, p)) & ~column(conclusion)).not.toBe(0)
        if (needless) seen.needless++
      }
      if (proof!.rule === 'assumption') {
        seen.tableau++
        checkTableau(proof!)
      } else {
        seen.derived++
        expect(proof!.formulas).toEqual([conflict ? { op: 'bottom' } : conclusion])
        checkDerivation(proof!, premises)
      }
    } catch (cause) {
      throw new Error(`seed ${seed}: ${cause}`, { cause })
    }
  }
  expect(Math.min(seen.valid, seen.invalid)).toBeGreaterThan(total / 4)
  expect(Math.min(seen.clash, seen.needless, seen.derived, seen.tableau)).toBeGreaterThan(500)
})

test('a truth table settles up to 20 atoms that tableaux cannot', () => {
  const noise = Array.from({ length: 9 }, (_, i) => bin('or', atom(`a${2 * i}`), atom(`a${2 * i + 1}`)))
  const pairs = noise.map((_, i) => bin('or', atom(`a${i}`), atom(`a${17 - i}`)))
  const start = performance.now()
  expect(solve(argument([bin('imp', p, q), p, ...noise, ...pairs], q))).toMatchObject({ status: 'valid', warnings: ['needless-premises'] })
  expect(performance.now() - start).toBeLessThan(1500)
  expect(solve(argument([bin('imp', p, q), q, ...noise, ...pairs], p))).toMatchObject({ status: 'invalid', countermodel: { p: false, q: true } })
})

test.each<[string, Formula[], Formula]>([
  ['modus-ponens', [bin('imp', p, q), p], q],
  ['modus-tollens', [bin('imp', p, q), not(q)], not(p)],
  ['hypothetical-syllogism', [bin('imp', p, q), bin('imp', q, r)], bin('imp', p, r)],
  ['disjunctive-syllogism', [bin('or', p, q), not(p)], q],
  ['dilemma', [bin('or', p, q), bin('imp', p, r), bin('imp', q, r)], r],
  ['conjunction', [p, q], bin('and', p, q)],
  ['addition', [p], bin('or', p, q)],
  ['simplification', [bin('and', p, q)], q],
  ['de-morgan', [not(bin('or', p, q))], bin('and', not(p), not(q))],
])('derives by %s', (rule, premises, conclusion) =>
  expect(solve(argument(premises, conclusion)).proof).toMatchObject({ rule, formulas: [conclusion] }),
)

test.each<[string, Formula[], Formula]>([
  ['affirming-consequent', [bin('imp', p, q), q], p],
  ['denying-antecedent', [bin('imp', p, q), not(p)], not(q)],
  ['denying-antecedent', [bin('imp', not(p), q), p], not(q)],
  ['affirming-disjunct', [bin('or', p, q), p], not(q)],
  ['affirming-disjunct', [bin('or', p, q), q], not(p)],
])('names the fallacy of %s', (code, premises, conclusion) =>
  expect(solve(argument(premises, conclusion)).warnings).toEqual([code]),
)

test('modus ponens is valid', () => {
  expect(solve(argument([bin('imp', p, q), p], q))).toMatchObject(answer({ status: 'valid' }))
})

test('affirming the consequent is invalid', () => {
  expect(solve(argument([bin('imp', r, w), w], r))).toMatchObject(
    answer({ status: 'invalid', countermodel: { r: false, w: true }, warnings: ['affirming-consequent'] }),
  )
})

test('contradictory premises are named', () => {
  const absurd = bin('and', { op: 'top' }, { op: 'bottom' })
  expect(solve(argument([p, q, not(p)], absurd))).toMatchObject(
    answer({ status: 'valid', warnings: ['inconsistent-premises'], conflict: ['0', '2'] }),
  )
})

test('answers match the contract', () => {
  for (const request of [argument([], p), argument([p], p), argument([p, not(p)], q), { ...argument([], p), logic: 'other' }]) {
    expect(isRequest(request)).toBe(true)
    expect(matches(schema.$defs.response!, solve(request), schema.$defs)).toBe(true)
  }
})

test.each(logics)('the laws of $id hold without premises', ({ id, laws }) => {
  expect(laws.length > 0).toBe(id !== 'k3-propositional')
  for (const law of laws) expect(solve({ ...argument([], law), logic: id }).status).toBe('valid')
})

test('an unknown logic is an error', () => {
  expect(solve({ ...argument([], p), logic: 'other' })).toEqual(answer({ status: 'error', error: 'unknown-logic' }))
})

const nest = (depth: number, f: Formula) => {
  for (let i = 0; i < depth; i++) f = not(f)
  return f
}
const unknown = (code: 'limit-nodes' | 'limit-atoms' | 'limit-time') => answer({ status: 'unknown', warnings: [code] })

test('too many nodes is unknown', () => {
  expect(solve(argument([], nest(LIMITS.nodes, p)))).toEqual(unknown('limit-nodes'))
  expect(solve(argument([], nest(200_000, p)))).toEqual(unknown('limit-nodes'))
  expect(solve(argument(Array(LIMITS.nodes).fill(p), p))).toEqual(unknown('limit-nodes'))
})

test('too many atoms is unknown', () => {
  const premises = (n: number) => Array.from({ length: n }, (_, i) => atom(`a${i}`))
  expect(solve(argument(premises(LIMITS.atoms), atom('a0'))).status).toBe('valid')
  expect(solve(argument(premises(LIMITS.atoms), p))).toEqual(unknown('limit-atoms'))
})

test('deep and long formulas within the limits are solved', () => {
  const deepest = LIMITS.nodes - 2
  expect(solve(argument([p], nest(deepest, p))).status).toBe('valid')
  expect(solve(argument([p], nest(deepest - 1, p))).countermodel).toEqual({ p: true })

  const chain = (op: 'and' | 'or' | 'imp' | 'iff', left: boolean) =>
    Array(LIMITS.nodes / 2 - 2).fill(p).reduce((f: Formula, a: Formula) => (left ? bin(op, f, a) : bin(op, a, f)), p)
  for (const op of ['and', 'or', 'iff'] as const)
    for (const left of [true, false]) expect(solve(argument([p], chain(op, left))).status).toBe('valid')
  expect(solve(argument([], chain('imp', false))).status).toBe('valid')

  const steps = Array.from({ length: 49 }, (_, i) => bin('imp', atom(`a${i}`), atom(`a${i + 1}`)))
  expect(solve(argument([atom('a0'), ...steps], atom('a49'))).status).toBe('valid')
})

test('a formula entails itself, however hard to analyse', () => {
  const parity = Array.from({ length: 40 }, (_, i) => atom(`a${i}`)).reduce((a, b) => bin('iff', a, b))
  expect(solve(argument([parity], structuredClone(parity))).status).toBe('valid')
})

test('running out of time is unknown', () => {
  // Seven pigeons do not fit into six holes: valid, but exponential for tableaux.
  const sits = (pigeon: number, hole: number) => atom(`${'abcdefg'[pigeon]}${hole}`)
  const pigeons = [0, 1, 2, 3, 4, 5, 6]
  const holes = [0, 1, 2, 3, 4, 5]
  const premises = [
    ...pigeons.map((i) => holes.map((h) => sits(i, h)).reduce((a, b) => bin('or', a, b))),
    ...holes.flatMap((h) =>
      pigeons.flatMap((i) => pigeons.slice(i + 1).map((j) => not(bin('and', sits(i, h), sits(j, h))))),
    ),
  ]
  const start = performance.now()
  expect(solve(argument(premises, { op: 'bottom' }), { ...LIMITS, ms: 30 })).toEqual(unknown('limit-time'))
  expect(performance.now() - start).toBeLessThan(150)
})
