import { wording, type Kind, type Names } from '../../contract'
import type { Key } from '../../i18n/index.svelte'

const human = {
  en: { name: 'Man', is: 'is a man', plural: 'men', are: 'are men' },
  uk: { name: 'Людина', is: 'є людиною', plural: 'люди', are: 'є людьми' },
}
const mortal = {
  en: { name: 'Mortal', is: 'is mortal', plural: 'mortals', are: 'are mortal' },
  uk: { name: 'Смертне', is: 'є смертним', plural: 'смертні', are: 'смертні' },
}
const socrates: Names = { pred: { H: human, M: mortal }, const: { s: { en: { name: 'Socrates' }, uk: { name: 'Сократ' } } } }
const rain: Names = {
  atom: {
    r: { en: { name: 'it rains' }, uk: { name: 'іде дощ' } },
    w: { en: { name: 'the street is wet' }, uk: { name: 'вулиця мокра' } },
  },
}
const drinks: Names = {
  atom: {
    t: { en: { name: 'Ann drinks tea' }, uk: { name: 'Анна п’є чай' } },
    c: { en: { name: 'Ann drinks coffee' }, uk: { name: 'Анна п’є каву' } },
  },
}
const illness: Names = {
  atom: {
    d: { en: { name: 'Ann is ill' }, uk: { name: 'Анна хвора' } },
    f: { en: { name: 'the test gives a false alarm' }, uk: { name: 'тест помилково позитивний' } },
  },
}
const ravens: Names = { pred: { B: { en: { name: 'Black', is: 'is a black raven' }, uk: { name: 'Чорний', is: 'є чорним круком' } } } }

const example = (name: Key, logic: string, names: Names, ...rows: string[]) => ({
  name,
  names,
  argument: JSON.stringify({ v: 1, logic: `classical-${logic}`, names, rows: rows.map((text) => ({ op: 'text', text })) }),
})

export const examples = [
  example('example.socrates', 'first-order', socrates, '∀x (H(x) → M(x))', 'H(s)', 'M(s)'),
  example('example.ravens', 'first-order', ravens, 'B(a)', 'B(b)', 'B(c)', 'B(d)'),
  example('example.test', 'propositional', illness, 'd ∨ f', 'd'),
  example('example.rain', 'propositional', rain, 'r → w', '¬w', '¬r'),
  example('note.affirming-consequent', 'propositional', rain, 'r → w', 'w', 'r'),
  example('note.denying-antecedent', 'propositional', rain, 'r → w', '¬r', '¬w'),
  example('note.affirming-disjunct', 'propositional', drinks, 't ∨ c', 't', '¬c'),
]

/** What the letters stand for. */
export const key = (names: Names, lang: string) =>
  (['atom', 'pred', 'const'] as Kind[])
    .flatMap((kind) => Object.keys(names[kind] ?? {}).map((symbol) => {
      const { is, name } = wording(names, kind, symbol, lang)
      return `${symbol}: ${is ?? name}`
    }))
    .join(', ')
