import { LIMITS, matches, schema, type Schema } from '../contract'

/** Something saved under a name. */
export interface Item {
  name: string
  /** When it was saved, in ms. */
  at: number
}

export const NAME = 80

const content = ({ name: _, at: __, ...rest }: Item) => JSON.stringify(rest)

function numbered(name: string, n: number) {
  const suffix = n > 1 ? ` (${n})` : ''
  return name.slice(0, NAME - suffix.length) + suffix
}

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
    if (json.length > LIMITS.saved) return null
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

  /** The text in storage, if it is not a library of this sort. */
  function broken(): string | null {
    const old = localStorage.getItem(key)
    return old && !unpack(old) ? old : null
  }

  return {
    pack,
    unpack,
    read,

    /** Whether something is stored that cannot be read. */
    damaged() {
      try {
        return broken() !== null
      } catch {
        return false
      }
    },

    /** Apart from when they were saved. */
    same: (a: T, b: T) => content(a) === content(b),

    put: (items: T[], item: T) => [item, ...items.filter((i) => i.name !== item.name)],

    /** Adds what is new and never replaces: a taken name gets a number. */
    merge(items: T[], added: T[]): T[] {
      const all = [...items]
      const taken = new Map(items.map((i) => [i.name, content(i)]))
      /** By original name: the next number to try and what the numbers before it hold. */
      const tried = new Map<string, { n: number; seen: Set<string> }>()
      for (const item of added) {
        const state = tried.get(item.name) ?? { n: 1, seen: new Set() }
        tried.set(item.name, state)
        let name = numbered(item.name, state.n)
        for (let held; (held = taken.get(name)) !== undefined; name = numbered(item.name, ++state.n)) state.seen.add(held)
        const own = content(item)
        if (state.seen.has(own)) continue
        taken.set(name, own)
        all.push({ ...item, name })
      }
      return all.sort((a, b) => b.at - a.at)
    },

    /** Applies a change to what is stored now, as another tab may have saved meanwhile. Null if it cannot be stored. */
    update(change: (items: T[]) => T[]): T[] | null {
      try {
        const old = broken()
        if (old) {
          let copy = `${key}.damaged`
          for (let n = 2; ![null, old].includes(localStorage.getItem(copy)); n++) copy = `${key}.damaged.${n}`
          localStorage.setItem(copy, old)
        }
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
