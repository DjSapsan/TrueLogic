import { expect, test } from 'vitest'
import { LIMITS, type Formula } from '../contract'
import { logics } from '../engine/logics'
import { solve } from '../engine/solve'
import { syntax } from '../syntax'
import { areDefinitions, language, MOST, unfold, usable, type Definition } from './define'
import { Editor } from './editor.svelte'
import { fits, pack, unpack, type Draft } from './model'

const p: Formula = { op: 'atom', name: 'p' }
const q: Formula = { op: 'atom', name: 'q' }
const xor: Definition = { symbol: '⊕', arity: 2, formula: { op: 'not', args: [{ op: 'iff', args: [p, q] }] } }
const nand: Definition = { symbol: '↑', arity: 2, formula: { op: 'not', args: [{ op: 'and', args: [p, q] }] } }
const first: Definition = { symbol: '#', arity: 2, formula: p }
const twice: Definition = { symbol: '*', arity: 1, formula: { op: 'and', args: [p, p] } }
const logic = logics[0]!

function mulberry32(seed: number) {
  return (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * n)
  }
}
/** The truth value, by calling a definition as a function of the values of its operands. */
function truth(d: Draft, row: Record<string, boolean>, defined: Definition[]): boolean {
  if (d.op === 'atom') return row[d.name!]!
  const [a, b] = (d.args ?? []).map((x) => truth(x, row, defined)) as [boolean, boolean]
  const own = defined.find((c) => c.symbol === d.op)
  if (own) return truth(own.formula, { p: a, q: b }, [])
  return { top: true, bottom: false, not: !a, and: a && b, or: a || b, imp: !a || b, iff: a === b }[d.op as 'and']
}

test('unfolding keeps the truth value, and folded formulas survive printing and reading', () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ p: !!(i & 1), q: !!(i & 2), r: !!(i & 4) }))
  let compared = 0
  for (let seed = 0; seed < 3000; seed++) {
    const below = mulberry32(seed)
    const formula = (size: number, atoms: string, own: Definition[]): Formula => {
      if (size < 2) return below(9) ? { op: 'atom', name: atoms[below(atoms.length)]! } : { op: below(2) ? 'top' : 'bottom' }
      const pick = own.length && below(2) ? own[below(own.length)]! : { symbol: ['and', 'or', 'imp', 'iff', 'not'][below(5)]!, arity: 2 }
      const left = pick.symbol === 'not' || pick.arity === 1 ? size - 1 : 1 + below(size - 1)
      const args = [formula(left, atoms, own), ...(left < size - 1 || (pick.symbol !== 'not' && pick.arity === 2) ? [formula(Math.max(1, size - 1 - left), atoms, own)] : [])]
      return { op: pick.symbol, args } as Formula
    }
    const defined = ['#', '⊕', '*'].map((symbol, i): Definition => {
      const arity = i < 2 ? 2 : 1
      return { symbol, arity, formula: formula(1 + below(6), 'pq'.slice(0, arity), []) }
    })
    expect(areDefinitions(defined)).toBe(true)
    const folded = formula(1 + below(8), 'pqr', defined)
    const plain = unfold(folded, defined) as Formula
    const text = syntax.print(folded, language(logic, defined))
    expect(syntax.parse(text, language(logic, defined)), text).toEqual({ ok: true, formula: folded })
    for (const row of rows) expect(truth(plain, row, []), text).toBe(truth(folded, row, defined))
    if (fits([plain]) && solve({ v: 1, id: '', logic: logic.id, premises: [], conclusion: plain }).status === 'valid') compared++
  }
  expect(compared).toBeGreaterThan(100)
})

test('a defined connective with two places needs brackets next to others', () => {
  const own = language(logic, [xor, nand, twice])
  for (const text of ['p ⊕ q ⊕ r', 'p ⊕ q ↑ r', 'p ∧ q ⊕ r', 'p ⊕ q → r', 'p → ¬q ⊕ r']) expect(syntax.parse(text, own), text).toMatchObject({ ok: false, code: 'chain' })
  for (const text of ['¬p ⊕ *q', '(p ⊕ q) ⊕ r', '(p ∧ q) ⊕ r', '¬(p ⊕ q)', '*(p ⊕ q) ∧ r', '¬*¬p']) {
    const read = syntax.parse(text, own)
    expect(read.ok && syntax.print(read.formula, own)).toBe(text)
  }
})

test('symbols that mean something already cannot be taken', () => {
  for (const symbol of ['⊕', '↑', '#', '*', '+', '★', '😀']) expect(usable(symbol), symbol).toBe(true)
  for (const symbol of ['', ' ', 'a', 'Ж', '1', '⊕⊕', '\u0301', '\u200b', '\u202e', '□', '◇', ...'()[]{}<>-=~!&|,.:', ...logics.flatMap((l) => [...l.connectives, ...(l.firstOrder?.quantifiers ?? [])].map((c) => c.symbol))])
    expect(usable(symbol), JSON.stringify(symbol)).toBe(false)
})

test('stored connectives come back, malicious ones are refused', () => {
  const save = (connectives: unknown, ...rows: unknown[]) => JSON.stringify({ v: 1, connectives, rows })
  const row = { op: '⊕', args: [p, { op: 'text', text: 'p ⊕' }] }
  const work = unpack(save([xor], row), logics)!
  expect(work.defined).toEqual([xor])
  expect(JSON.parse(pack(work))).toMatchObject({ connectives: [xor], rows: [row] })
  expect(JSON.parse(pack(unpack('{"v":1,"rows":[{"op":"top"}]}', logics)!))).not.toHaveProperty('connectives')

  const nest = (symbol: string, depth: number, f: unknown = p): unknown => (depth ? nest(symbol, depth - 1, { op: symbol, args: [f] }) : f)
  const discarding = (depth: number, f: unknown): unknown => (depth ? discarding(depth - 1, { op: '#', args: [p, f] }) : f)
  const x: Formula = { op: 'pred', name: 'F', args: [{ op: 'const', name: 'a' }] }
  const start = performance.now()
  for (const bad of [
    save([], row),
    save([nand], row),
    save({}, p),
    save(null, row),
    save([xor, xor], p),
    save([{ ...xor, symbol: 'and' }], p),
    save([{ ...xor, symbol: '∧' }], p),
    save([{ ...xor, symbol: 'x' }], p),
    save([{ ...xor, symbol: '__proto__' }], p),
    save([{ ...xor, arity: 1 }], p),
    save([{ ...xor, arity: 3 }], p),
    save([{ ...xor, name: 1 }], p),
    save([{ ...xor, extra: 1 }], p),
    save([{ ...xor, formula: { op: 'atom', name: 'r' } }], p),
    save([{ ...xor, formula: { op: '⊕', args: [p, q] } }], p),
    save([xor, { ...nand, formula: { op: '⊕', args: [p, q] } }], p),
    save([{ ...xor, formula: x }], p),
    save([{ ...xor, formula: { op: 'text', text: 'p' } }], p),
    save([{ ...xor, formula: { op: 'not', args: [p, q] } }], p),
    save([xor], { op: '⊕', args: [p] }),
    save([xor], { op: '⊕', args: [p, q, p] }),
    save([xor], { op: '⊕', name: 'p', args: [p, q] }),
    save([xor], { op: 'not', args: [{ op: '↑', args: [p, q] }] }),
    save([twice], nest('*', 12)),
    save([twice], nest('*', 45)),
    save([twice, first], discarding(3, nest('*', 40))),
    save([first], discarding(LIMITS.depth, p)),
    save([{ ...twice, formula: nest('not', LIMITS.depth) }], p),
    save([{ ...twice, formula: 'deep' }], p).replace('"deep"', `${'{"op":"not","args":['.repeat(30_000)}{"op":"atom","name":"p"}${']}'.repeat(30_000)}`),
    save(Array.from({ length: MOST + 1 }, (_, i) => ({ ...xor, symbol: String.fromCodePoint(0x2654 + i) })), p),
  ])
    expect(unpack(bad, logics), bad.slice(0, 200)).toBeNull()
  expect(performance.now() - start).toBeLessThan(1000)
  expect(unpack(save([twice], nest('*', 8)), logics)).not.toBeNull()
})

test('the editor: beyond it formulas are unfolded; connectives are defined, changed, removed and undone', () => {
  const editor = new Editor(logics, syntax)
  const conclusion = () => editor.conclusion && syntax.print(editor.conclusion, logic)
  const folded = () => syntax.print(editor.doc.at(-1)!.draft as Formula, editor.language)
  const type = (text: string) => {
    editor.type(editor.doc.at(-1)!.id, text)
    editor.commit()
  }
  type('r ⊕ s')
  expect(conclusion()).toBeNull()
  editor.define(xor)
  expect([folded(), conclusion()]).toEqual(['r ⊕ s', '¬(r ↔ s)'])
  editor.edit(editor.doc.at(-1)!.id)
  expect(editor.doc.at(-1)!.draft).toEqual({ op: 'text', text: 'r ⊕ s' })
  editor.commit()

  // a connective may use earlier ones, not itself
  expect(editor.definition('p ⊕ ¬q', 2)).toEqual({ ok: true, formula: unfold({ op: '⊕', args: [p, { op: 'not', args: [q] }] } as unknown as Draft, [xor]) })
  expect(editor.definition('p ⊕ q', 2, editor.defined[0])).toMatchObject({ ok: false, code: 'unexpected' })
  expect(editor.definition('p ⊕ q', 1)).toMatchObject({ ok: false, code: 'places' })
  expect(editor.definition('p ∧ r', 2)).toMatchObject({ ok: false, code: 'places' })
  editor.use('classical-first-order')
  for (const text of ['∀x Fx', 'p ∧ Fa', 'a = b']) expect(editor.definition(text, 2)).toMatchObject({ ok: false, code: 'places' })

  expect(editor.isFree('⊕')).toBe(false)
  expect(editor.isFree('⊕', editor.defined[0])).toBe(true)
  expect(editor.define({ ...xor, arity: 1, formula: p }, editor.defined[0])).toBe(false)
  editor.define({ ...nand, symbol: '#' }, editor.defined[0])
  expect([folded(), conclusion()]).toEqual(['r # s', '¬(r ∧ s)'])
  editor.undefine(editor.defined[0]!)
  expect([folded(), conclusion(), editor.defined]).toEqual(['¬(r ∧ s)', '¬(r ∧ s)', []])
  editor.undo()
  expect([folded(), conclusion()]).toEqual(['r # s', '¬(r ∧ s)'])
  editor.undo()
  expect([folded(), conclusion()]).toEqual(['r ⊕ s', '¬(r ↔ s)'])
  editor.clear()
  expect(editor.defined).toEqual([])
  editor.undo()
  expect(editor.load(pack(editor))).toBe(true)
  expect([folded(), conclusion()]).toEqual(['r ⊕ s', '¬(r ↔ s)'])
})

test('nesting that would blow up is too large, typed or defined', () => {
  const editor = new Editor(logics, syntax)
  editor.define(twice)
  const id = editor.doc[0]!.id
  const start = performance.now()
  editor.type(id, `${'*'.repeat(45)}p`)
  expect(editor.conclusion).toBeNull()
  editor.commit()
  expect(editor.full).toBe(true)
  expect(editor.definition(`${'*'.repeat(45)}p`, 1)).toMatchObject({ ok: false, code: 'limit' })
  editor.type(id, `${'*'.repeat(6)}p`)
  editor.commit()
  expect(editor.full).toBe(false)
  const wide = Array(20).fill(p).reduce((a: Formula, b: Formula): Formula => ({ op: 'and', args: [a, b] }))
  expect(editor.define({ ...twice, formula: wide }, editor.defined[0])).toBe(false)
  expect(editor.defined).toEqual([twice])
  expect(performance.now() - start).toBeLessThan(500)
})
