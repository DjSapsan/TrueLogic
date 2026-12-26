import type { Names } from '../../contract'
import { createLibrary, type Item } from '../../library'

export interface Dictionary extends Item {
  names: Names
}

export const library = createLibrary<Dictionary>('truelogic.dictionaries', { names: { $ref: '#/$defs/names' } })

export const starter: Dictionary = {
  name: '',
  at: 0,
  names: {
    atom: {
      r: { en: { name: 'it rains' }, uk: { name: 'іде дощ' } },
      w: { en: { name: 'the street is wet' }, uk: { name: 'вулиця мокра' } },
    },
    const: {
      s: { en: { name: 'Socrates' }, uk: { name: 'Сократ' } },
      p: { en: { name: 'Plato' }, uk: { name: 'Платон' } },
    },
    pred: {
      H: {
        en: { name: 'Man', is: 'is a man', plural: 'men', are: 'are men' },
        uk: { name: 'Людина', is: 'є людиною', plural: 'люди', are: 'є людьми' },
      },
      M: {
        en: { name: 'Mortal', is: 'is mortal', plural: 'mortals', are: 'are mortal' },
        uk: { name: 'Смертне', is: 'є смертним', plural: 'смертні', are: 'смертні' },
      },
      G: {
        en: { name: 'Greek', is: 'is a Greek', plural: 'Greeks', are: 'are Greeks' },
        uk: { name: 'Грек', is: 'є греком', plural: 'греки', are: 'є греками' },
      },
    },
  },
}
