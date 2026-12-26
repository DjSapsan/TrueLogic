import { expect, test } from 'vitest'
import en from './en.json'
import { i18n, t, type Key } from './index.svelte'
import uk from './uk.json'

const placeholders = (text: string) => (text.match(/\{\w+\}/g) ?? []).sort()

test('both languages have the same keys', () => expect(Object.keys(uk).sort()).toEqual(Object.keys(en).sort()))

test.each(Object.keys(en) as Key[])('texts of "%s" match', (key) => {
  expect(en[key].trim()).not.toBe('')
  expect(uk[key].trim()).not.toBe('')
  expect(placeholders(uk[key])).toEqual(placeholders(en[key]))
})

test('t follows the language', () => {
  i18n.lang = 'en'
  expect(t('premise', { n: 2 })).toBe('P2')
  expect(t('status.valid')).toBe('valid')
  i18n.lang = 'uk'
  expect(t('premise', { n: 2 })).toBe('З2')
  expect(t('status.valid')).toBe('випливає')
})

test('parameters are inserted literally', () => {
  i18n.lang = 'en'
  for (const char of ['$&', '$1', '{char}', '{n}', '<b>'])
    expect(t('parse.unexpected', { char })).toBe(`unexpected “${char}”`)
})
