import { matches, schema, type Schema } from '../contract'

/** Something saved under a name. */
export interface Item {
  name: string
  /** When it was saved, in ms. */
  at: number
}

export const NAME = 80
const SIZE = 5_000_000

const content = ({ name: _, at: __, ...rest }: Item) => JSON.stringify(rest)

/** Named things in the browser's storage and in files. `properties` and `optional` describe an item apart from its name and time. */
export function createLibrary<T extends Item>(key: string, properties: Record<string, Schema>, optional: Record<string, Schema> = {}) {
  const stored: Schema = {
    type: 'object',
    required: ['v', 'items'],
    additionalProperties: false,
    properties: {
      v: { enum: [1] },
      items: {
        type: 'array',
        maxItems: 10_000,
        items: {
          type: 'object',
          required: ['name', 'at', ...Object.keys(properties)],
          additionalProperties: false,
          properties: { name: { type: 'string', maxLength: NAME }, at: { type: 'number' }, ...properties, ...optional },
        },
      },
    },
  }

  const pack = (items: T[]) => JSON.stringify({ v: 1, items })

  /** Files and storage are untrusted: null unless it is a library of this sort. */
  function unpack(json: string): T[] | null {
    if (json.length > SIZE) return null
    try {
      const data = JSON.parse(json)
      return matches(stored, data, schema.$defs) ? data.items : null
    } catch {
      return null
    }
  }

  function read(): T[] {
    try {
      return unpack(localStorage.getItem(key) ?? '') ?? []
    } catch {
      return []
    }
  }

  return {
    pack,
    unpack,
    read,

    /** Apart from when they were saved. */
    same: (a: T, b: T) => content(a) === content(b),

    put: (items: T[], item: T) => [item, ...items.filter((i) => i.name !== item.name)],

    /** Adds what is new and never replaces: a taken name gets a number. */
    merge(items: T[], added: T[]): T[] {
      const all = [...items]
      for (const item of added) {
        let { name } = item
        let taken: T | undefined
        for (let n = 2; (taken = all.find((i) => i.name === name)); n++) {
          if (content(taken) === content(item)) break
          const suffix = ` (${n})`
          name = item.name.slice(0, NAME - suffix.length) + suffix
        }
        if (!taken) all.push({ ...item, name })
      }
      return all.sort((a, b) => b.at - a.at)
    },

    /** Applies a change to what is stored now, as another tab may have saved meanwhile. Null if it cannot be stored. */
    update(change: (items: T[]) => T[]): T[] | null {
      try {
        const old = localStorage.getItem(key)
        if (old && !unpack(old)) localStorage.setItem(`${key}.damaged`, old)
        const json = pack(change(read()))
        if (!unpack(json)) return null
        localStorage.setItem(key, json)
        return read()
      } catch {
        return null
      }
    },
  }
}

export type Library<T extends Item> = ReturnType<typeof createLibrary<T>>

export function download(name: string, json: string) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000)
}

/** The text of the chosen file; empty if it is too large. */
export async function chosen(input: HTMLInputElement): Promise<string | null> {
  const file = input.files?.[0]
  const text = file && (file.size < 20_000_000 ? await file.text() : '')
  input.value = ''
  return text ?? null
}
