import { expect, test, vi } from 'vitest'
import { LIMITS, type Formula } from '../../contract'
import { logics } from '../../engine/logics'
import { solve } from '../../engine/solve'
import { syntax } from '../../syntax'
import { i18n } from '../../i18n/index.svelte'
import { missing, say } from '../../library/say'
import { library, recheck, theory, type Saved } from './library'
import { readyMade } from './ready'

const logic = logics.find((l) => l.firstOrder)!
const read = (text: string): Formula => {
  const result = syntax.parse(text, logic)
  if (!result.ok) throw new Error(text)
  return result.formula
}
const check = (formula: string, used: string[], axioms: string[]) =>
  recheck({ formula: read(formula), used: used.map(read) }, axioms.map(read), logic.id, async (r) => solve(r))

test('a theorem is proven again from the axioms as they are now', async () => {
  const [irreflexive, transitive] = ['∀x¬Rxx', '∀x∀y∀z(Rxy ∧ Ryz → Rxz)'] as const
  const asymmetric = '∀x∀y(Rxy → ¬Ryx)'
  const both = { state: 'ok', used: [irreflexive, transitive].map(read) }
  expect(await check(asymmetric, [irreflexive, transitive], [irreflexive, transitive, '∃xFx'])).toEqual(both)
  expect(await check(asymmetric, [irreflexive, transitive], [irreflexive])).toEqual({ state: 'lost' })
  expect(await check(asymmetric, [irreflexive], [irreflexive, transitive])).toEqual(both)
  expect(await check('Fa', ['∀xFx'], ['Fa'])).toEqual({ state: 'ok', used: [read('Fa')] })
  expect(await check('p ∨ ¬p', [], ['∀xFx'])).toEqual({ state: 'ok', used: [] })
  expect(await check('Fa', [], ['p', '¬p'])).toEqual({ state: 'clash' })
})

test('theories are checked when read', () => {
  const theory: Saved = { name: 'T', at: 1, logic: logic.id, axioms: [read('∀xFx')], names: {}, theorems: [{ formula: read('Fa'), used: [read('∀xFx')] }] }
  expect(library.unpack(library.pack([theory]))).toEqual([theory])
  const labelled = { ...theory, labels: [{ en: 'All' }] }
  expect(library.unpack(library.pack([labelled]))).toEqual([labelled])
  for (const bad of [{ axioms: ['p'] }, { names: { pred: { F: { en: { name: 1 } } } } }, { names: { other: {} } }, { theorems: [{ formula: read('p') }] }, { labels: [{ en: 1 }] }, { labels: ['All'] }])
    expect(library.unpack(library.pack([{ ...theory, ...bad } as unknown as Saved]))).toBeNull()
})

test('theorems that cannot be shown are left out, whether from a file or from storage', () => {
  const deep = (levels: number) => Array.from({ length: levels - 1 }).reduce((f: Formula): Formula => ({ op: 'not', args: [f] }), read('p'))
  const wide = (levels: number): Formula => (levels > 1 ? { op: 'and', args: [wide(levels - 1), wide(levels - 1)] } : read('p'))
  const good = [read('q'), deep(LIMITS.depth), wide(9)].map((formula) => ({ formula, used: [] as Formula[] }))
  const bad = [deep(LIMITS.depth + 1), deep(3000), wide(10), read('q')].map((formula) => ({ formula, used: [] as Formula[] }))
  const saved: Saved = { name: 'T', at: 1, logic: logic.id, axioms: [read('p')], names: {}, theorems: [...good, ...bad, { formula: read('r'), used: [deep(LIMITS.depth + 1)] }] }
  const json = library.pack([saved])
  expect(library.unpack(json)).toEqual([{ ...saved, theorems: good }])
  const stored = new Map([['truelogic.theories', json]])
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) })
  expect(library.read()).toEqual([{ ...saved, theorems: good }])
  expect(library.update((all) => all)).toEqual([{ ...saved, theorems: good }])
  expect(stored.get('truelogic.theories')).toBe(library.pack([{ ...saved, theorems: good }]))
  vi.unstubAllGlobals()
})

test('a theory without a name is not imported', () => {
  const saved: Saved = { name: 'T', at: 1, logic: logic.id, axioms: [read('p')], names: {}, theorems: [] }
  expect(library.unpack(library.pack([saved, { ...saved, name: ' ' }]))).toBeNull()
})

test('a theory keeps the names of its own symbols only, whatever their order', () => {
  const [O, a, R] = ['O', 'a', 'R'].map((name) => ({ en: { name } }))
  const saved = theory('T', logic.id, [{ formula: read('∀x¬Oxx') }], { pred: { R: R!, O: O! }, const: { a: a! } })
  expect(saved.names).toEqual({ pred: { O } })
  expect(saved).not.toHaveProperty('labels')
})

test.each(readyMade)('$title: can be true, needs all its axioms, and reads as sentences', ({ theory: { axioms, names, labels } }) => {
  expect(labels).toHaveLength(axioms.length)
  const ask = (premises: Formula[], conclusion: Formula) =>
    solve({ v: 1, id: '', logic: logic.id, premises: premises.map((formula, i) => ({ id: `${i}`, formula })), conclusion })
  // a countermodel to falsity is a world where all axioms are true
  expect(ask(axioms, read('⊥')).status).toBe('invalid')
  axioms.forEach((axiom, i) => expect(ask(axioms.toSpliced(i, 1), axiom).status).toBe('invalid'))
  expect(missing(axioms, names)).toEqual([])
  for (const axiom of axioms) expect(syntax.parse(syntax.print(axiom, logic), logic)).toEqual({ ok: true, formula: axiom })
})

test('axioms of ready-made theories in words', () => {
  const words = (n: number) => readyMade[n]!.theory.axioms.map((f) => say(f, readyMade[n]!.theory.names))
  i18n.lang = 'en'
  expect(words(0)).toEqual(['for every x, x is not older than x', 'for every x, y, z, if x is older than y and y is older than z, then x is older than z'])
  expect(words(3)).toMatchInlineSnapshot(`
    [
      "for every x, y, if x is a point and y is a point and x is not y, then for some z, z is a line and x lies on z and y lies on z",
      "for every x, y, z, v, if x is a point and y is a point and x is not y and z is a line and v is a line and x lies on z and y lies on z and x lies on v and y lies on v, then z is v",
      "for every z, if z is a line, then for some x, y, x is a point and y is a point and x is not y and x lies on z and y lies on z",
    ]
  `)
  i18n.lang = 'uk'
  expect(readyMade.flatMap((_, n) => words(n))).toMatchInlineSnapshot(`
    [
      "для кожного x: x не старше за x",
      "для кожного x, y, z: якщо x старше за y і y старше за z, то x старше за z",
      "для кожного x: x є ровесником x",
      "для кожного x, y: якщо x є ровесником y, то y є ровесником x",
      "для кожного x, y, z: якщо x є ровесником y і y є ровесником z, то x є ровесником z",
      "для кожного x, y: якщо x є батьком чи матір’ю y, то x є предком y",
      "для кожного x, y, z: якщо x є предком y і y є предком z, то x є предком z",
      "для кожного x: x не є предком x",
      "для кожного x, y: якщо x є точкою і y є точкою і x — не y, то для деякого z: z є прямою і x лежить на z і y лежить на z",
      "для кожного x, y, z, v: якщо x є точкою і y є точкою і x — не y і z є прямою і v є прямою і x лежить на z і y лежить на z і x лежить на v і y лежить на v, то z — це v",
      "для кожного z: якщо z є прямою, то для деякого x, y: x є точкою і y є точкою і x — не y і x лежить на z і y лежить на z",
    ]
  `)
  i18n.lang = 'en'
})
