export type Kind = 'atom' | 'const' | 'pred'

/** How a symbol reads in one language. Predicates need more than a name to make sentences. */
export interface Wording {
  name?: string
  /** After its first argument: “is a man”, “loves”, “gives … to …”. */
  is?: string
  /** After “all”: “men”. */
  plural?: string
  /** After a plural: “are men”. */
  are?: string
}

/** What symbols stand for, by kind, symbol and language. Display only: reasoning never sees it. */
export type Names = Partial<Record<Kind, Record<string, Record<string, Wording>>>>

/** What an axiom is called, by language. Display only. */
export type Label = Record<string, string>
export const called = (label: Label | undefined, lang: string) => label?.[lang] || Object.values(label ?? {})[0] || ''

/** In the given language, or else in any other. */
export function wording(names: Names, kind: Kind, symbol: string, lang: string): Wording {
  const all = names[kind]?.[symbol]
  return all?.[lang] ?? Object.values(all ?? {})[0] ?? {}
}
