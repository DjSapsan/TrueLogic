import { beforeEach, expect, test } from 'vitest'
import { LIMITS, type Formula, type Names } from '../contract'
import { logics } from '../engine/logics'
import { i18n } from '../i18n/index.svelte'
import { syntax } from '../syntax'
import { missing, say, sentences } from './say'

const read = (text: string): Formula => {
  const result = syntax.parse(text, logics.find((l) => l.firstOrder)!)
  if (!result.ok) throw new Error(`${text}: ${result.code}`)
  return result.formula
}
const names: Names = {
  atom: { r: { en: { name: 'it rains' }, uk: { name: 'іде дощ' } }, w: { en: { name: 'the street is wet' } } },
  const: { s: { en: { name: 'Socrates' }, uk: { name: 'Сократ' } }, p: { en: { name: 'Plato' } } },
  pred: {
    H: { en: { is: 'is a man', plural: 'men', are: 'are men' }, uk: { is: 'є людиною', plural: 'люди', are: 'є людьми' } },
    M: { en: { is: 'is mortal', are: 'are mortal' }, uk: { is: 'є смертним', are: 'смертні' } },
    C: { en: { is: 'has a cause' } },
    L: { en: { is: 'loves', are: 'love' } },
    G: { en: { is: 'gives … to …' } },
    D: { en: { is: 'must leave', are: 'must leave' } },
    E: { en: { is: 'can’t swim' } },
    K: { en: { name: 'Man', is: 'is a man', plural: 'men' }, uk: { name: 'Людина' } },
  },
}
beforeEach(() => {
  i18n.lang = 'en'
})

test.each([
  ['r → w', 'if it rains, then the street is wet'],
  ['¬r', 'it is not the case that it rains'],
  ['¬r ∧ w', '(it is not the case that it rains) and the street is wet'],
  ['¬(r ∧ w)', 'it is not the case that (it rains and the street is wet)'],
  ['r ∨ w → q ∧ r', 'if it rains or the street is wet, then q and it rains'],
  ['(r → w) → q', 'if (if it rains, then the street is wet), then q'],
  ['r ∧ (w ∨ q)', 'it rains and (the street is wet or q)'],
  ['r ∧ w ∧ q', 'it rains and the street is wet and q'],
  ['Hs', 'Socrates is a man'],
  ['¬Hs', 'Socrates is not a man'],
  ['¬Cs', 'it is not the case that Socrates has a cause'],
  ['¬Ds', 'it is not the case that Socrates must leave'],
  ['∃x(Hx ∧ ¬Dx)', 'for some x, x is a man and (it is not the case that x must leave)'],
  ['¬Es', 'it is not the case that Socrates can’t swim'],
  ['Lsp', 'Socrates loves Plato'],
  ['Ksp', 'Man(Socrates, Plato)'],
  ['¬Ksp', 'it is not the case that Man(Socrates, Plato)'],
  ['Gspa', 'Socrates gives Plato to a'],
  ['Rsa', 'R(Socrates, a)'],
  ['Fa', 'a is F'],
  ['s = p', 'Socrates is Plato'],
  ['s ≠ p', 'Socrates is not Plato'],
  ['∀x(Hx → Mx)', 'all men are mortal'],
  ['∀x(Mx → Hx)', 'everything that is mortal is a man'],
  ['∀x(Hx → ¬Mx)', 'no men are mortal'],
  ['¬∃x(Hx ∧ Mx)', 'no men are mortal'],
  ['¬∃x(Mx ∧ Hx)', 'nothing that is mortal is a man'],
  ['∃x(Hx ∧ Mx)', 'some men are mortal'],
  ['∃x(Hx ∧ ¬Mx)', 'some men are not mortal'],
  ['∃x(Cx ∧ Mx)', 'something that has a cause is mortal'],
  ['∀x(Hx → Lxs)', 'all men love Socrates'],
  ['∀xMx', 'everything is mortal'],
  ['¬∃xMx', 'nothing is mortal'],
  ['¬∀x(Hx → Mx)', 'it is not the case that all men are mortal'],
  ['∀x∃yLxy', 'for every x, for some y, x loves y'],
  ['∀x∀y∀z(Lxy ∧ Lyz → Lxz)', 'for every x, y, z, if x loves y and y loves z, then x loves z'],
  ['∀x∀x(Lxx)', 'for every x, for every x, x loves x'],
  ['∀x∀yMy', 'for every x, everything is mortal'],
  ['∀x(Hx → Lxx)', 'for every x, if x is a man, then x loves x'],
  ['∀xLxx ∧ r', '(for every x, x loves x) and it rains'],
])('%s reads “%s”', (text, words) => expect(say(read(text), names)).toBe(words))

test('denying a denial is never lost', () => {
  for (const text of ['¬∀x(Hx → ¬Mx)', '¬∃x(Hx ∧ ¬Mx)', '¬¬r', '¬∀xMx'])
    expect(say(read(text), names)).toMatch(/^it is not the case that/)
})

test('an argument becomes sentences; letters without a name stay small', () => {
  const socrates = [read('∀x(Hx → Mx)'), read('Hs')]
  expect(sentences(socrates, read('Ms'), names, [])).toEqual(['All men are mortal.', 'Socrates is a man.', 'Therefore, Socrates is mortal.'])
  expect(sentences([read('q')], read('Fa'), names, missing([read('q'), read('Fa')], names))).toEqual(['q.', 'Therefore, a is F.'])
  expect(sentences([], read('r'), names, [])).toEqual(['It rains.'])
  i18n.lang = 'uk'
  expect(sentences(socrates, read('Ms'), names, [])).toEqual(['Усі люди смертні.', 'Сократ є людиною.', 'Отже, Сократ є смертним.'])
  expect(say(read('¬Ms'), names)).toBe('Сократ не є смертним')
})

test('words of another language are not denied by the rules of this one', () => {
  i18n.lang = 'uk'
  for (const [text, words] of [
    ['¬Cs', 'неправда, що Сократ has a cause'],
    ['¬∃xCx', 'неправда, що щось has a cause'],
    ['¬∃x(Hx ∧ Cx)', 'неправда, що щось, що є людиною, has a cause'],
    ['∀x(Hx → ¬Cx)', 'для кожного x: якщо x є людиною, то неправда, що x has a cause'],
    ['¬Ks', 'Сократ не є Людина'],
    ['¬Fs', 'Сократ не є F'],
  ])
    expect(say(read(text!), names)).toBe(words)
})

test('names cannot inject other texts, and depth is no problem', () => {
  expect(say(read('Hs ∧ r'), { ...names, const: { s: { en: { name: '{b} $& …' } } } })).toBe('{b} $& … is a man and it rains')
  let deep = read('r')
  for (let i = 1; i < LIMITS.depth; i++) deep = { op: 'not', args: [deep] }
  expect(say(deep, names)).toContain('it rains')
})

test('necessity and possibility', () => {
  const r: Formula = { op: 'atom', name: 'r' }
  expect(say({ op: 'imp', args: [{ op: 'box', args: [r] }, { op: 'diamond', args: [r] }] }, names)).toBe('if it is necessary that it rains, then it is possible that it rains')
  expect(say({ op: 'box', args: [{ op: 'not', args: [r] }] }, names)).toBe('it is necessary that (it is not the case that it rains)')
})
