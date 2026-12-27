import { expect, test } from 'vitest'
import { LIMITS, type Formula } from '../contract'
import { logics } from '../engine/logics'
import { syntax } from '../syntax'
import { Editor } from './editor.svelte'
import { closed, pack, unpack, unpackOpened, type Draft } from './model'

const saved = (logic: string, ...rows: string[]) => JSON.stringify({ v: 1, logic, rows: rows.map((text) => ({ op: 'text', text })) })
const start = (logic: string, ...rows: string[]) => new Editor(logics, syntax, saved(logic, ...rows))
const read = (text: string) => {
  const parsed = syntax.parse(text, logics[1]!)
  return (parsed.ok && parsed.formula) as Formula
}
const last = (editor: Editor) => editor.doc.at(-1)!.id

test('an answer in another logic can still be printed', () => {
  const editor = new Editor(logics, syntax)
  for (const text of ['∃x F(x)', 'a = b']) expect(editor.print(read(text))).toBe(text)
  expect(editor.print({ op: 'box', args: [{ op: 'atom', name: 'p' }] })).toBe('□p')
})

test('a formula too long as text stays in blocks, and can be stored', () => {
  let all: Draft[] = Array.from({ length: 256 }, (_, i) => ({ op: 'atom', name: `p${100 + i}` }))
  while (all.length > 1) all = all.flatMap((a, i) => (i % 2 ? [] : [{ op: 'and', args: [a, all[i + 1]!] }]))
  const long = { v: 1, rows: [all[0]] }
  for (const act of [(e: Editor) => e.edit(last(e)), (e: Editor) => e.typeOver(last(e), '&'), (e: Editor) => e.type(last(e), 'p'.repeat(LIMITS.chars + 1))]) {
    const editor = new Editor(logics, syntax, JSON.stringify(long))
    act(editor)
    expect([editor.full, editor.doc[0]!.draft]).toEqual([true, all[0]])
    expect(unpack(pack(editor), logics)).not.toBeNull()
  }
  const editor = start('classical-propositional', `${'('.repeat(LIMITS.chars)}`)
  editor.insert({ op: 'atom', name: 'p' }, 'p')
  expect([editor.full, editor.doc[0]!.draft.text!.length]).toEqual([true, LIMITS.chars])
})

test('opening a block without changing it keeps what can be redone', () => {
  const editor = start('classical-propositional', 'p')
  editor.addBy()
  editor.undo()
  editor.edit(last(editor))
  expect(editor.canRedo).toBe(false)
  editor.commit()
  expect([editor.canUndo, editor.canRedo]).toEqual([false, true])
  editor.redo()
  expect(editor.doc).toHaveLength(2)

  // an unfinished step below the undone one
  editor.edit(last(editor))
  editor.add()
  editor.undo()
  editor.commit()
  expect(editor.canRedo).toBe(true)
  editor.edit(last(editor))
  editor.type(last(editor), 'q')
  editor.commit()
  expect(editor.canRedo).toBe(false)
})

test('the name of a theory goes with its last axiom', () => {
  const editor = start('classical-propositional', 'p')
  editor.adopt({ name: 'T', logic: 'classical-propositional', axioms: [read('p'), read('q')], names: {} })
  editor.remove(editor.doc[0]!.id)
  expect(editor.theory).toBe('T')
  editor.remove(editor.doc[0]!.id)
  expect(editor.theory).toBe('')
  editor.undo()
  expect(editor.theory).toBe('T')
  editor.adopt({ name: 'none yet', logic: 'classical-propositional', axioms: [], names: {} })
  editor.add()
  expect(editor.theory).toBe('none yet')
})

test('a theory is refused if the argument uses what its logic lacks', () => {
  const editor = start('modal-k', '□p')
  const theory = { name: 'T', logic: 'classical-first-order', axioms: [read('∀x Fx')], names: {} }
  expect(editor.adopt(theory)).toBe(false)
  expect([editor.axioms, editor.theory, editor.canUndo]).toEqual([[], '', false])
  expect(editor.adopt(null)).toBe(true)
  editor.clear()
  expect(editor.adopt(theory)).toBe(true)
  expect(editor.logic.id).toBe('classical-first-order')
})

test('□ and ◇ typed as two characters go in front of a block, like ¬', () => {
  const type = (from: string, ...keys: string[]) => {
    const editor = start('modal-k', from)
    editor.typeOver(last(editor), keys[0]!)
    for (const key of keys.slice(1)) editor.type(last(editor), editor.doc.at(-1)!.draft.text! + key)
    editor.commit()
    return editor.conclusion ? syntax.print(editor.conclusion, editor.logic) : editor.doc.at(-1)!.draft.text
  }
  expect(type('p', '[', ']')).toBe('□p')
  expect(type('p → q', '<', '>')).toBe('◇(p → q)')
  expect(type('p', '<', '-', '>', 'q')).toBe('p ↔ q')
  expect(type('p', '&', '[', ']', 'q')).toBe('p ∧ □q')
})

test('a conclusion that makes no sense, by itself or with the premises, is kept from the panels', () => {
  const shown = (...rows: string[]) => {
    const { conclusion, symbols, unfinished } = start('classical-first-order', ...rows)
    return [conclusion && syntax.print(conclusion, logics[1]!), symbols.map((s) => s.symbol + s.places).join(' '), unfinished]
  }
  expect(shown('F(a)', 'G(b)')).toEqual(['G(b)', 'a0 b0 F1 G1', false])
  expect(shown('F(a)', 'G(x)')).toEqual([null, 'a0 F1', false])
  expect(shown('F(a)', 'F(a, b)')).toEqual([null, 'a0 F1', false])
  expect(shown('F(x)', 'G(x)')).toEqual([null, 'F1', true])
  expect(shown('p &', 'F(a) ∧ F(a, b)')).toEqual([null, '', true])
  expect(shown('F(x)', 'G(b)')).toEqual(['G(b)', 'b0 F1 G1', true])
})

test('what is open belongs to the undo steps, and is forgotten with the argument', () => {
  const editor = start('classical-propositional', 'p')
  editor.setOpened('file', 'one')
  expect(editor.canUndo).toBe(false)
  expect(editor.load(saved('classical-propositional', 'q'))).toBe(true)
  expect(editor.opened).toEqual(closed)
  editor.setOpened('file', 'two')
  editor.rename({ atom: { q: { en: { name: 'rain' } } } })
  editor.setOpened('dictionary', 'words')
  expect(pack(editor)).not.toContain('two')
  const now = { file: 'two', dictionary: 'words' }
  editor.clear()
  expect(editor.opened).toEqual(closed)
  editor.undo()
  expect(editor.opened).toEqual(now)
  editor.undo()
  expect(editor.opened).toEqual({ file: 'two', dictionary: '' })
  editor.undo()
  expect(editor.opened).toEqual({ file: 'one', dictionary: '' })
  editor.redo()
  editor.redo()
  expect(editor.opened).toEqual(now)

  expect(new Editor(logics, syntax, pack(editor), JSON.stringify(now)).opened).toEqual(now)
  expect(new Editor(logics, syntax, '{', JSON.stringify(now)).opened).toEqual(closed)
  for (const bad of [null, '', 'my argument', '"two"', 'null', '{"file":"two"}', '{"file":1,"dictionary":""}', JSON.stringify({ ...now, more: '' })])
    expect(unpackOpened(bad), String(bad)).toEqual(closed)
})

test('an argument may be as large as a dictionary', () => {
  const names = { atom: Object.fromEntries(Array.from({ length: 40_000 }, (_, i) => [`p${i}`, { en: { name: `statement ${i}` } }])) }
  const json = JSON.stringify({ v: 1, names, rows: [{ op: 'top' }] })
  expect(json.length).toBeGreaterThan(1_000_000)
  expect(unpack(json, logics)).not.toBeNull()
})
