import { expect, test } from 'vitest'
import { NAME } from '../../library'
import { decode, encode, merge, pack, put, unpack, type Item } from './library'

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
  for (const bad of ['', '[]', '{"v":2,"items":[]}', pack([item('x'.repeat(NAME + 1), 1)]), pack([{ ...item('a', 1), argument: 'p' }]), ' '.repeat(6e6)])
    expect(unpack(bad)).toBeNull()
})

test('saving replaces by name, opening a file never does', () => {
  expect(put([item('a', 1), item('b', 2)], item('a', 3, { n: 'new' }))).toEqual([item('a', 3, { n: 'new' }), item('b', 2)])
  const merged = merge([item('a', 5)], [item('a', 1), item('a', 7, { n: 'other' }), item('a', 8, { n: 'third' }), item('b', 6)])
  expect(merged.map((i) => i.name)).toEqual(['a (3)', 'a (2)', 'b', 'a'])
  expect(merge(merged, merged)).toEqual(merged)
})
