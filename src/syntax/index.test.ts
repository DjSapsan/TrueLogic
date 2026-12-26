import { describe, expect, test } from 'vitest'
import { syntax } from '.'
import { LIMITS, type Formula, type Logic, type ParseCode, type Term } from '../contract'

const logic: Logic = {
  id: 'test',
  laws: [],
  connectives: [
    { op: 'not', arity: 1, symbol: '¬', precedence: 5 },
    { op: 'and', arity: 2, symbol: '∧', precedence: 4 },
    { op: 'or', arity: 2, symbol: '∨', precedence: 3 },
    { op: 'imp', arity: 2, symbol: '→', precedence: 2 },
    { op: 'iff', arity: 2, symbol: '↔', precedence: 1 },
    { op: 'top', arity: 0, symbol: '⊤', precedence: 6 },
    { op: 'bottom', arity: 0, symbol: '⊥', precedence: 6 },
  ],
}
const parse = (text: string) => syntax.parse(text, logic)
const print = (formula: Formula) => syntax.print(formula, logic)

const atom = (name: string): Formula => ({ op: 'atom', name })
const [p, q, r] = [atom('p'), atom('q'), atom('r')]
const not = (a: Formula): Formula => ({ op: 'not', args: [a] })
const binary = (op: 'and' | 'or' | 'imp' | 'iff') => (a: Formula, b: Formula): Formula => ({ op, args: [a, b] })
const [and, or, imp, iff] = [binary('and'), binary('or'), binary('imp'), binary('iff')]

test.each<[string, Formula]>([
  ['p', p],
  ['p12', atom('p12')],
  ['¬p', not(p)],
  ['~p', not(p)],
  ['!p', not(p)],
  ['p∧q', and(p, q)],
  ['p&q', and(p, q)],
  ['p∨q', or(p, q)],
  ['p|q', or(p, q)],
  ['p→q', imp(p, q)],
  ['p->q', imp(p, q)],
  ['p↔q', iff(p, q)],
  ['p<->q', iff(p, q)],
  ['⊤→⊥', imp({ op: 'top' }, { op: 'bottom' })],
  [' \tp\u00a0 ->\n( q ) ', imp(p, q)],
  ['¬p ∧ q ∨ r → p ↔ q', iff(imp(or(and(not(p), q), r), p), q)],
  ['p ↔ q → r ∨ p ∧ ¬q', iff(p, imp(q, or(r, and(p, not(q)))))],
  ['p → q → r', imp(p, imp(q, r))],
  ['p ∧ q ∧ r', and(and(p, q), r)],
  ['p ∨ q ∨ r', or(or(p, q), r)],
  ['(p ↔ q) ↔ r', iff(iff(p, q), r)],
  ['p ↔ (q ↔ r)', iff(p, iff(q, r))],
  ['¬¬(p ∧ q)', not(not(and(p, q)))],
  ['((p))', p],
])('reads %s', (text, formula) => expect(parse(text)).toEqual({ ok: true, formula }))

test.each<[string, ParseCode, number]>([
  ['', 'operand', 0],
  ['p ->', 'operand', 4],
  ['p ∧ ∨ q', 'operand', 4],
  ['∧ p', 'operand', 0],
  ['()', 'operand', 1],
  ['(p ∧ )', 'operand', 5],
  ['¬', 'operand', 1],
  ['p q', 'unexpected', 2],
  ['pq', 'unexpected', 1],
  ['p1q', 'unexpected', 2],
  ['p (q)', 'unexpected', 2],
  ['p ¬q', 'unexpected', 2],
  ['p ⊤', 'unexpected', 2],
  ['(p) q', 'unexpected', 4],
  ['1', 'unexpected', 0],
  ['p -', 'unexpected', 2],
  ['p <', 'unexpected', 2],
  ['p <- q', 'unexpected', 2],
  ['p -> -', 'unexpected', 5],
  ['P', 'first-order', 0],
  ['∀x p', 'first-order', 0],
  ['p ∧ р', 'letter', 4],
  ['pQ', 'first-order', 1],
  ['p ∧ 𝑝', 'letter', 4],
  ['(p', 'bracket', 0],
  ['((p)', 'bracket', 0],
  ['p ∧ (', 'bracket', 4],
  ['p)', 'bracket', 1],
  ['(p))', 'bracket', 3],
  ['p ∧ )', 'bracket', 4],
  ['p ↔ q ↔ r', 'chain', 6],
  ['p <-> q -> r <-> p', 'chain', 13],
  ['(p ↔ q ↔ r)', 'chain', 7],
  // the leftmost problem wins
  ['p q P', 'unexpected', 2],
  ['(p P', 'bracket', 0],
  ['p P (', 'first-order', 2],
  ['p ↔ q ↔', 'chain', 6],
])('reports %s as %s at %i', (text, code, at) => expect(parse(text)).toEqual({ ok: false, code, at }))

test('takes symbols, precedence and available connectives from the logic', () => {
  const other: Logic = {
    ...logic,
    connectives: [
      { op: 'not', arity: 1, symbol: '−', precedence: 5 },
      { op: 'and', arity: 2, symbol: '∧', precedence: 3 },
      { op: 'or', arity: 2, symbol: '∨', precedence: 4 },
    ],
  }
  const formula = and(not(p), or(q, r))
  expect(syntax.print(formula, other)).toBe('−p ∧ q ∨ r')
  for (const text of ['−p ∧ q ∨ r', '~p & q | r']) expect(syntax.parse(text, other)).toEqual({ ok: true, formula })
  for (const text of ['p <-> q', 'p ↔ q', 'p → q']) {
    expect(syntax.parse(text, other)).toEqual({ ok: false, code: 'unexpected', at: 2 })
  }
})

test('limits length and nesting', () => {
  const { chars, depth } = LIMITS
  expect(parse('p' + ' '.repeat(chars - 1)).ok).toBe(true)
  expect(parse('p' + ' '.repeat(chars))).toEqual({ ok: false, code: 'limit', at: chars })
  expect(parse('p q' + ' '.repeat(chars))).toEqual({ ok: false, code: 'unexpected', at: 2 })
  expect(parse(`(${'p&'.repeat(chars)}p)`)).toEqual({ ok: false, code: 'limit', at: chars })
  const nested: ((n: number) => string)[] = [
    (n) => '~'.repeat(n) + 'p',
    (n) => 'p&'.repeat(n) + 'p',
    (n) => 'p->'.repeat(n) + 'p',
    (n) => '~('.repeat(n) + 'p' + ')'.repeat(n),
  ]
  for (const text of nested) {
    expect(parse(text(depth - 1)).ok).toBe(true)
    expect(parse(text(depth))).toMatchObject({ ok: false, code: 'limit' })
  }
})

test('survives the longest text', () => {
  const half = LIMITS.chars / 2 - 1
  expect(parse('('.repeat(half) + 'p' + ')'.repeat(half))).toEqual({ ok: true, formula: p })
  expect(parse('('.repeat(LIMITS.chars))).toEqual({ ok: false, code: 'bracket', at: 0 })
  expect(parse(')'.repeat(LIMITS.chars))).toEqual({ ok: false, code: 'bracket', at: 0 })
  for (const step of ['~', 'p&', 'p->']) {
    const text = step.repeat((LIMITS.chars - 1) / step.length) + 'p'
    expect(parse(text)).toMatchObject({ ok: false, code: 'limit' })
  }
})

test('prints 1000 nested connectives', () => {
  const nest = (wrap: (f: Formula) => Formula) => {
    let f = p
    for (let i = 0; i < 1000; i++) f = wrap(f)
    return print(f)
  }
  expect(nest(not)).toBe('¬'.repeat(1000) + 'p')
  expect(nest((f) => and(f, q))).toBe('p' + ' ∧ q'.repeat(1000))
  expect(nest((f) => imp(q, f))).toBe('q → '.repeat(1000) + 'p')
  expect(nest((f) => iff(f, q))).toBe('('.repeat(999) + 'p ↔ q' + ') ↔ q'.repeat(999))
})

let seed = 1
const random = (n: number) => {
  seed = (seed * 48271) % 2147483647
  return seed % n
}
const generate = (depth: number): Formula => {
  if (depth === 1 || random(5) === 0) {
    return [p, q, r, atom('s10'), { op: 'top' } as Formula, { op: 'bottom' } as Formula][random(6)]!
  }
  const sub = () => generate(depth - 1)
  return random(5) === 0 ? not(sub()) : [and, or, imp, iff][random(4)]!(sub(), sub())
}

test('prints what it reads back, with no bracket to spare', () => {
  let pairs = 0
  for (let i = 0; i < 4000; i++) {
    const formula = generate(1 + random(7))
    const text = print(formula)
    expect(parse(text)).toEqual({ ok: true, formula })

    const open: number[] = []
    for (const { 0: char, index } of text.matchAll(/[()]/g)) {
      if (char === '(') {
        open.push(index)
        continue
      }
      const start = open.pop()!
      const without = parse(text.slice(0, start) + text.slice(start + 1, index) + text.slice(index + 1))
      if (without.ok) expect(JSON.stringify(without.formula), text).not.toBe(JSON.stringify(formula))
      pairs++
    }
  }
  expect(pairs).toBeGreaterThan(5000)
})

describe('first-order', () => {
  const fol: Logic = {
    ...logic,
    firstOrder: {
      quantifiers: [
        { op: 'forall', symbol: '∀', precedence: 5 },
        { op: 'exists', symbol: '∃', precedence: 5 },
      ],
      identity: '=',
    },
  }
  const term = (name: string): Term => ({ op: name >= 'v' ? 'var' : 'const', name })
  const pred = (name: string, ...args: string[]): Formula => ({ op: 'pred', name, args: args.map(term) })
  const eq = (a: string, b: string): Formula => ({ op: 'eq', args: [term(a), term(b)] })
  const all = (v: string, body: Formula): Formula => ({ op: 'forall', args: [term(v), body] })
  const some = (v: string, body: Formula): Formula => ({ op: 'exists', args: [term(v), body] })

  test.each<[string, Formula]>([
    ['F(a)', pred('F', 'a')],
    ['Fa', pred('F', 'a')],
    ['R(x, y2)', pred('R', 'x', 'y2')],
    ['Rxy2', pred('R', 'x', 'y2')],
    ['R1( a ,b )', pred('R1', 'a', 'b')],
    ['a = b', eq('a', 'b')],
    ['a != b', not(eq('a', 'b'))],
    ['a≠b', not(eq('a', 'b'))],
    ['¬a = b', not(eq('a', 'b'))],
    ['∀x (Hx → Mx)', all('x', imp(pred('H', 'x'), pred('M', 'x')))],
    ['forall x(Hx -> Mx)', all('x', imp(pred('H', 'x'), pred('M', 'x')))],
    ['∀x Hx → Mx', imp(all('x', pred('H', 'x')), pred('M', 'x'))],
    ['∀x∃y¬Rxy', all('x', some('y', not(pred('R', 'x', 'y'))))],
    ['¬∃x p & q', and(not(some('x', p)), q)],
    ['p = q | p', or(eq('p', 'q'), p)],
    ['e & f', and(atom('e'), atom('f'))],
  ])('reads %s', (text, formula) => expect(syntax.parse(text, fol)).toEqual({ ok: true, formula }))

  test.each<[string, ParseCode, number]>([
    ['F', 'term', 1],
    ['F()', 'term', 2],
    ['F(a', 'bracket', 1],
    ['F(a,)', 'term', 4],
    ['F(a b)', 'unexpected', 4],
    ['F(G)', 'letter', 2],
    ['F(р)', 'letter', 2],
    ['a =', 'term', 3],
    ['∀ p', 'variable', 2],
    ['∀x', 'operand', 2],
    ['p F(a)', 'unexpected', 2],
    ['Ж', 'letter', 0],
  ])('reports %s as %s at %i', (text, code, at) => expect(syntax.parse(text, fol)).toEqual({ ok: false, code, at }))

  test('reads single terms', () => {
    expect(syntax.parseTerm(' a1 ', false)).toEqual({ ok: true, formula: term('a1') })
    expect(syntax.parseTerm('x', true)).toEqual({ ok: true, formula: term('x') })
    expect(syntax.parseTerm('a', true)).toEqual({ ok: false, code: 'variable', at: 0 })
    expect(syntax.parseTerm('a b', false)).toEqual({ ok: false, code: 'unexpected', at: 2 })
    expect(syntax.parseTerm('F', false)).toEqual({ ok: false, code: 'letter', at: 0 })
    expect(syntax.parseTerm('', false)).toEqual({ ok: false, code: 'term', at: 0 })
  })

  test('prints what it reads back', () => {
    const make = (depth: number): Formula => {
      if (depth === 1) return [p, pred('F', 'x'), pred('R', 'a', 'y'), eq('x', 'b'), { op: 'top' } as Formula][random(5)]!
      const sub = () => make(depth - 1)
      return [() => not(sub()), () => all('x', sub()), () => some('y', sub()), () => and(sub(), sub()), () => or(sub(), sub()), () => imp(sub(), sub()), () => iff(sub(), sub())][random(7)]!()
    }
    for (let i = 0; i < 3000; i++) {
      const formula = make(1 + random(6))
      expect(syntax.parse(syntax.print(formula, fol), fol)).toEqual({ ok: true, formula })
    }
    expect(syntax.print(all('x', imp(not(eq('x', 'a')), some('y', pred('R', 'x', 'y')))), fol)).toBe('∀x (¬x = a → ∃y R(x, y))')
  })
})

test('□ and ◇ are read and printed where the logic has them', () => {
  const modal: Logic = {
    ...logic,
    connectives: [...logic.connectives, { op: 'box', arity: 1, symbol: '□', precedence: 5 }, { op: 'diamond', arity: 1, symbol: '◇', precedence: 5 }],
  }
  const box = (f: Formula): Formula => ({ op: 'box', args: [f] })
  const diamond = (f: Formula): Formula => ({ op: 'diamond', args: [f] })
  for (const [formula, text, typed] of [
    [imp(box(p), box(box(p))), '□p → □□p', '[]p -> [][]p'],
    [box(imp(p, q)), '□(p → q)', '[](p->q)'],
    [iff(not(diamond(p)), box(not(p))), '¬◇p ↔ □¬p', '~<>p <-> []~p'],
  ] as const) {
    expect(syntax.print(formula, modal)).toBe(text)
    for (const t of [text, typed]) expect(syntax.parse(t, modal)).toEqual({ ok: true, formula })
  }
  for (const text of ['□p', '[]p', '◇p', '<>p']) expect(parse(text)).toEqual({ ok: false, code: 'modal', at: 0 })
})
