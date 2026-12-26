import { matches, schema, type Formula, type Schema } from '../../contract'
import { createLibrary, type Item } from '../../library'
import { fits, key, MAX_LINES, type Line, type OwnRule } from './check'

/** What a proof is about. */
export interface Argument {
  logic: string
  premises: Formula[]
  conclusion: Formula | null
}
export interface Saved extends Argument {
  lines: Line[]
}

export type StoredRule = Item & OwnRule

const formula: Schema = { $ref: '#/$defs/formula' }
const formulas = (maxItems: number): Schema => ({ type: 'array', maxItems, items: formula })
const own = { premises: formulas(4), conclusion: formula }
export const rules = createLibrary<StoredRule>('truelogic.rules', own)

const KEY = 'truelogic.proofs'
const MANY = 100
const proofs: Schema = {
  type: 'array',
  maxItems: MANY,
  items: {
    type: 'object',
    required: ['logic', 'premises', 'conclusion', 'lines'],
    additionalProperties: false,
    properties: {
      logic: { type: 'string' },
      premises: formulas(1000),
      // a list, as there may be none
      conclusion: formulas(1),
      lines: {
        type: 'array',
        maxItems: MAX_LINES,
        items: {
          type: 'object',
          required: ['formula', 'rule', 'from', 'depth'],
          additionalProperties: false,
          properties: {
            formula,
            rule: { type: 'string', maxLength: 40 },
            from: { type: 'array', maxItems: 6, items: { type: 'number' } },
            depth: { type: 'number' },
            own: { type: 'object', required: ['name', 'premises', 'conclusion'], additionalProperties: false, properties: { name: { type: 'string', maxLength: 80 }, ...own } },
          },
        },
      },
    },
  },
}

const ofRule = (r: OwnRule) => [...r.premises, r.conclusion]

/** Storage is untrusted: nothing unless it holds proofs. Whether their steps are right is checked when they are shown. */
export function unpack(json: string | null): Saved[] {
  if (!json || json.length > 5_000_000) return []
  try {
    const data = JSON.parse(json)
    if (!matches(proofs, data, schema.$defs)) return []
    return (data as (Omit<Saved, 'conclusion'> & { conclusion: Formula[] })[])
      .filter((p) => [...p.premises, ...p.conclusion, ...p.lines.flatMap((l) => [l.formula, ...(l.own ? ofRule(l.own) : [])])].every(fits))
      .map((p) => ({ ...p, conclusion: p.conclusion[0] ?? null }))
  } catch {
    return []
  }
}
export const pack = (all: Saved[]) => JSON.stringify(all.slice(0, MANY).map((p) => ({ ...p, conclusion: p.conclusion ? [p.conclusion] : [] })))

const set = (formulas: Formula[]) => [...new Set(formulas.map(key))].sort().join()
export const about = ({ logic, premises, conclusion }: Argument) => [logic, set(premises), conclusion ? key(conclusion) : ''].join('\n')

export function read(): Saved[] {
  try {
    return unpack(localStorage.getItem(KEY))
  } catch {
    return []
  }
}

/** Keeps a proof in place of the older one of the same argument; false if it cannot be stored. */
export function keep(proof: Saved): boolean {
  try {
    const others = read().filter((p) => about(p) !== about(proof))
    localStorage.setItem(KEY, pack(proof.lines.some((l) => l.rule !== 'premise') ? [proof, ...others] : others))
    return true
  } catch {
    return false
  }
}

/**
 * Whether a proof made for one argument may be shown for another: after an edit, not for something unrelated.
 * Two of logic, premises and conclusion must be the same, at most one premise lost, and a proof without premises is
 * for its own conclusion only.
 */
export function related(a: Argument, b: Argument): boolean {
  const now = new Set(b.premises.map(key))
  const lost = a.premises.filter((f) => !now.has(key(f))).length
  const conclusions = [a, b].map((x) => x.conclusion && key(x.conclusion))
  const same = [a.logic === b.logic, set(a.premises) === set(b.premises), conclusions[0] === conclusions[1]]
  return lost < 2 && same.filter(Boolean).length > 1 && (!!a.premises.length || same[2]!)
}

