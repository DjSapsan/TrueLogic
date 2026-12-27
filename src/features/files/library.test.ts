import { expect, test, vi } from 'vitest'
import { NAME } from '../../library'
import { damaged, decode, encode, merge, pack, put, read, unpack, update, type Item } from './library'

const item = (name: string, at: number, argument: object = { n: name }): Item => ({ name, at, argument })

test('a code restores the text exactly, also with line breaks and URL-safe letters', () => {
  const json = JSON.stringify({ text: 'р → «q» ∧ 😀 ???>>>' })
  const code = encode(json)
  expect(JSON.parse(decode(code)!)).toEqual(JSON.parse(json))
  expect(decode(code.replace(/.{20}/g, '$&\n'))).toBe(decode(code))
  expect(decode(code.replaceAll('+', '-').replaceAll('/', '_'))).toBe(decode(code))
  expect(decode('%%%')).toBeNull()
})

test('a library is checked when read', () => {
  const items = [item('a', 1), item('b', 2)]
  expect(unpack(pack(items))).toEqual(items)
  for (const bad of ['', '[]', '{"v":2,"items":[]}', pack([item('x'.repeat(NAME + 1), 1)]), pack([{ ...item('a', 1), argument: 'p' }]), ' '.repeat(6e6), pack(items).replace('"at":1', '"at":1e999')])
    expect(unpack(bad)).toBeNull()
})

test('saving replaces by name, opening a file never does', () => {
  expect(put([item('a', 1), item('b', 2)], item('a', 3, { n: 'new' }))).toEqual([item('a', 3, { n: 'new' }), item('b', 2)])
  const merged = merge([item('a', 5)], [item('a', 1), item('a', 7, { n: 'other' }), item('a', 8, { n: 'third' }), item('b', 6)])
  expect(merged.map((i) => i.name)).toEqual(['a (3)', 'a (2)', 'b', 'a'])
  expect(merge(merged, merged)).toEqual(merged)
})

test('many items of one name are numbered without delay', () => {
  const added = Array.from({ length: 10_000 }, (_, i) => item('a', 1, { i }))
  const start = performance.now()
  const merged = merge([item('a (3)', 1, { i: 5 })], [...added, ...added])
  expect(performance.now() - start).toBeLessThan(2000)
  expect(merged).toHaveLength(10_000)
  expect(new Set(merged.map((i) => i.name)).size).toBe(10_000)
  const long = merge([], [item('x'.repeat(NAME), 1, {}), item('x'.repeat(NAME), 1, { i: 1 })])
  expect(long[1]!.name).toBe(`${'x'.repeat(NAME - 4)} (2)`)
})

test('what cannot be read is reported and never lost', () => {
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => stored.set(key, value) })
  const save = (name: string) => update((all) => put(all, item(name, 1)))
  expect(damaged()).toBe(false)
  stored.set('truelogic.library', 'first')
  expect(read()).toEqual([])
  expect(damaged()).toBe(true)
  expect(update(() => [item('x'.repeat(NAME + 1), 1)])).toBeNull()
  expect(save('a')).toHaveLength(1)
  expect(damaged()).toBe(false)
  stored.set('truelogic.library', 'second')
  save('b')
  expect([...stored.keys()]).toEqual(['truelogic.library', 'truelogic.library.damaged', 'truelogic.library.damaged.2'])
  expect([...stored.values()].slice(1)).toEqual(['first', 'second'])
  vi.unstubAllGlobals()
})
