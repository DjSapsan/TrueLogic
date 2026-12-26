import { expect, test } from 'vitest'
import { LIMITS, type Logic, type Names } from '../contract'
import { logics } from '../engine/logics'
import { erase, get, host, land, move, pack, slot, unpack, type Doc, type Draft, type Work } from './model'

const p: Draft = { op: 'atom', name: 'p' }
const q: Draft = { op: 'atom', name: 'q' }
const bin = (op: 'and' | 'imp', a: Draft, b: Draft): Draft => ({ op, args: [a, b] })
const not = (a: Draft): Draft => ({ op: 'not', args: [a] })
const doc = (...drafts: Draft[]): Doc => drafts.map((draft, i) => ({ id: `r${i}`, draft }))
const drafts = (d: Doc) => d.map((r) => r.draft)

test('a block with a slot takes the target in, any other replaces it', () => {
  expect(land(p, bin('and', slot, slot), 0)).toEqual(bin('and', p, slot))
  expect(land(p, bin('and', slot, slot), 1)).toEqual(bin('and', slot, p))
  expect(land(p, bin('and', q, slot), 0)).toEqual(bin('and', q, p))
  expect(land(p, q, 0)).toBe(q)
  expect(land(slot, bin('and', slot, slot), 0)).toEqual(bin('and', slot, slot))
})

test('move swaps and extracts in a row, copies to another, and refuses a block dropped into itself', () => {
  const d = doc(bin('imp', p, not(q)), slot)
  expect(drafts(move(d, 'r0/0', 'r0/1', 0))).toEqual([bin('imp', not(q), p), slot])
  expect(drafts(move(d, 'r0/1/0', 'r0', 0))).toEqual([q, slot])
  expect(drafts(move(d, 'r0/1', 'r1', 0))).toEqual([bin('imp', p, not(q)), not(q)])
  expect(move(d, 'r0/1', 'r0/1/0', 0)).toBe(d)
})

test('erase works outwards but keeps the conclusion', () => {
  const [once, at] = erase(doc(bin('imp', p, q), slot), 'r0/0')
  expect(get(once, at)).toEqual(slot)
  expect(drafts(erase(once, at)[0])).toEqual([q, slot])
  expect(erase(doc(slot, p), 'r0')).toEqual([[{ id: 'r1', draft: p }], 'r1'])
  expect(drafts(erase(doc(p, slot), 'r1')[0])).toEqual([p, slot])
})

const x: Draft = { op: 'var', name: 'x' }
const a: Draft = { op: 'const', name: 'a' }
const F = (...args: Draft[]): Draft => ({ op: 'pred', name: 'F', args })
const all = (variable: Draft, body: Draft): Draft => ({ op: 'forall', args: [variable, body] })

test('terms, variables and formulas go only where they fit', () => {
  const d = doc(all(x, bin('and', F(a), slot)))
  expect(host(d, 'r0/1/0/0', x)).toBe('r0/1/0/0')
  expect(host(d, 'r0/1/0/0', p)).toBe('r0/1/0')
  expect(host(d, 'r0/0', a)).toBeUndefined()
  expect(host(d, 'r0/1/1', a)).toBeUndefined()
  expect(land(p, all(slot, slot), 0)).toEqual(all(slot, p))
  expect(land(p, F(slot), 0)).toEqual(F(slot))
  expect(drafts(move(d, 'r0/0', 'r0/1/0/0', 0))).toEqual([all(x, bin('and', F(x), slot))])
})

test('erasing a slot takes away a place or a quantifier', () => {
  expect(drafts(erase(doc(F(a, slot)), 'r0/1')[0])).toEqual([F(a)])
  expect(drafts(erase(doc(F(slot)), 'r0/0')[0])).toEqual([slot])
  expect(drafts(erase(doc(all(slot, p)), 'r0/0')[0])).toEqual([p])
  expect(drafts(erase(doc(all(x, slot)), 'r0/1')[0])).toEqual([slot])
  expect(drafts(erase(doc({ op: 'eq', args: [a, slot] }), 'r0/1')[0])).toEqual([slot])
})

test('stored work comes back whole, anything else is refused', () => {
  const [propositional, firstOrder] = logics as [Logic, Logic]
  const save = (doc: Doc, rest: Partial<Work> = {}) => pack({ doc, logic: firstOrder, names: {}, defined: [], theory: '', ...rest })
  const names: Names = { const: { s: { en: { name: 'Socrates' } } } }
  const work = doc(all(x, { op: 'text', text: 'Fx &' }), F({ op: 'text', text: '?' }), slot)
  work[0]!.axiom = true
  const back = unpack(save(work, { names, theory: 'T' }), logics)!
  expect(back).toMatchObject({ logic: firstOrder, names, theory: 'T' })
  expect(back.doc.map((r) => [r.draft, r.axiom])).toEqual(work.map((r) => [r.draft, !!r.axiom]))
  expect(unpack('{"v":1,"rows":[{"op":"top"}]}', logics)).toMatchObject({ logic: propositional, names: {}, theory: '' })
  const modal = logics.find((l) => l.id === 'modal-k')!
  expect(unpack(save(doc({ op: 'box', args: [p] }), { logic: modal }), logics)).toMatchObject({ logic: modal })
  let deep = p
  for (let i = 0; i < LIMITS.depth; i++) deep = not(deep)
  for (const bad of [
    null,
    '',
    '{}',
    '{"v":2,"rows":[{"op":"top"}]}',
    '{"v":1,"names":{"var":{}},"rows":[{"op":"top"}]}',
    '{"v":1,"names":{"atom":{"p":{"en":{"name":{}}}}},"rows":[{"op":"top"}]}',
    '{"v":1,"theory":{"name":"T","axioms":["p"]},"rows":[{"op":"top"}]}',
    save([]),
    save(doc(p), { logic: { ...firstOrder, id: 'other' } }),
    save(work, { logic: propositional }),
    save(doc(a)),
    save(doc(all(a, p))),
    save(doc(F(p))),
    save(doc(deep)),
    save(doc({ op: 'box', args: [p] })),
    save(doc(...Array(LIMITS.nodes + 1).fill(p))),
  ])
    expect(unpack(bad, logics)).toBeNull()
})
