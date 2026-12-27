import { LIMITS, parts, symbolsIn, type Formula, type Kind, type Label, type Names, type Request, type Response, type Solve } from '../../contract'
import { createLibrary, type Item } from '../../library'

export interface Theorem {
  formula: Formula
  /** The axioms it was proven from. */
  used: Formula[]
}

export interface Saved extends Item {
  logic: string
  axioms: Formula[]
  names: Names
  theorems: Theorem[]
  /** What the axioms are called, in their order. */
  labels?: Label[]
}

const key = (f: Formula) => JSON.stringify(f)

const formulas = { type: 'array', items: { $ref: '#/$defs/formula' } }
const all = createLibrary<Saved>(
  'truelogic.theories',
  {
    logic: { type: 'string' },
    axioms: formulas,
    names: { $ref: '#/$defs/names' },
    theorems: {
      type: 'array',
      maxItems: 1000,
      items: {
        type: 'object',
        required: ['formula', 'used'],
        additionalProperties: false,
        properties: { formula: { $ref: '#/$defs/formula' }, used: formulas },
      },
    },
  },
  { labels: { $ref: '#/$defs/labels' } },
)

function fits(formula: Formula): boolean {
  let level = [formula]
  for (let depth = 1, nodes = 1; level.length; depth++, nodes += level.length) {
    if (depth > LIMITS.depth || nodes > LIMITS.nodes) return false
    level = level.flatMap(parts)
  }
  return true
}
/** Without theorems that are too large to show or there twice. */
const sound = (items: Saved[]) =>
  items.map((item) => ({
    ...item,
    theorems: [...new Map(item.theorems.filter((o) => [o.formula, ...o.used].every(fits)).map((o) => [key(o.formula), o])).values()],
  }))

export const library: typeof all = {
  ...all,
  read: () => sound(all.read()),
  update: (change) => all.update((items) => change(sound(items))),
  unpack(json) {
    const items = all.unpack(json)
    return items?.every((i) => i.name.trim()) ? sound(items) : null
  },
}

/** A theory as it is saved: with the names of its own symbols only, always in the same order. */
export function theory(
  name: string,
  logic: string,
  axioms: { formula: Formula; label?: Label }[],
  names: Names,
  theorems: Theorem[] = [],
): Saved {
  const own: Names = {}
  const symbols = symbolsIn([...axioms, ...theorems].map((a) => a.formula))
  symbols.sort((a, b) => (a.kind + a.symbol < b.kind + b.symbol ? -1 : 1))
  for (const { kind, symbol } of symbols as { kind: Kind; symbol: string }[]) {
    const words = names[kind]?.[symbol]
    if (words) (own[kind] ??= {})[symbol] = words
  }
  const labels = axioms.map((a) => a.label ?? {})
  return {
    name,
    at: Date.now(),
    logic,
    axioms: axioms.map((a) => a.formula),
    names: own,
    theorems,
    ...(labels.some((l) => Object.keys(l).length) && { labels }),
  }
}

/** Ids of the premises the conclusion was found to need; null unless it follows from premises that can all be true. */
export function needed({ premises }: Request, { status, warnings, needless }: Response): string[] | null {
  if (status !== 'valid' || warnings.includes('inconsistent-premises')) return null
  if (warnings.includes('tautological-conclusion')) return []
  return premises.map((p) => p.id).filter((id) => !needless?.includes(id))
}

/** `ok` with the axioms used now, `lost`, `clash` of the axioms, or `unknown`. */
export type Check = { state: 'ok'; used: Formula[] } | { state: 'lost' | 'clash' | 'unknown' }

/** Saved theorems are never trusted: each is proven again, first from the axioms it used, then from all. */
export async function recheck(theorem: Theorem, axioms: Formula[], logic: string, solve: Solve): Promise<Check> {
  const present = new Set(axioms.map(key))
  const attempts = theorem.used.length < axioms.length && theorem.used.every((f) => present.has(key(f))) ? [theorem.used, axioms] : [axioms]
  let state: 'lost' | 'unknown' = 'lost'
  for (const from of attempts) {
    const request: Request = {
      v: 1,
      id: 'theorem',
      logic,
      premises: from.map((formula, i) => ({ id: `${i}`, formula })),
      conclusion: theorem.formula,
    }
    const response = await solve(request)
    if (response.warnings.includes('inconsistent-premises')) return { state: 'clash' }
    const ids = needed(request, response)
    if (ids) return { state: 'ok', used: ids.map((id) => from[+id]!) }
    state = response.status === 'invalid' ? 'lost' : 'unknown'
  }
  return { state }
}
