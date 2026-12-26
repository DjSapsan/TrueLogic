import type { Formula, Kind } from '.'

/** The formulas directly inside a formula; terms are not formulas. */
export function parts(f: Formula): Formula[] {
  switch (f.op) {
    case 'atom':
    case 'top':
    case 'bottom':
    case 'pred':
    case 'eq':
      return []
    case 'forall':
    case 'exists':
      return [f.args[1]]
    default:
      return f.args
  }
}

/** The symbols that names can be given to, in the order they occur. */
export function symbolsIn(formulas: Formula[]): { kind: Kind; symbol: string }[] {
  const found = new Map<string, { kind: Kind; symbol: string }>()
  const add = (kind: Kind, symbol: string) => found.set(`${kind} ${symbol}`, { kind, symbol })
  const visit = (f: Formula) => {
    if (f.op === 'atom' || f.op === 'pred') add(f.op, f.name)
    if (f.op === 'pred' || f.op === 'eq') f.args.forEach((a) => a.op === 'const' && add('const', a.name))
    parts(f).forEach(visit)
  }
  formulas.forEach(visit)
  return [...found.values()]
}

export const isFirstOrder = (f: Formula) =>
  f.op === 'pred' || f.op === 'eq' || f.op === 'forall' || f.op === 'exists'

export const isModal = (f: Formula) => f.op === 'box' || f.op === 'diamond'

export interface Fault {
  code: 'free' | 'arity'
  name: string
  /** Index of the formula. */
  at: number
}

/** A variable outside its quantifier, or a predicate with different numbers of places. */
export function fault(formulas: Formula[]): Fault | undefined {
  const places = new Map<string, number>()
  const check = (f: Formula, bound: string[], at: number): Fault | undefined => {
    if (f.op === 'pred') {
      const known = places.get(f.name) ?? f.args.length
      if (known !== f.args.length) return { code: 'arity', name: f.name, at }
      places.set(f.name, known)
    }
    if (f.op === 'pred' || f.op === 'eq') {
      const free = f.args.find((a) => a.op === 'var' && !bound.includes(a.name))
      return free && { code: 'free', name: free.name, at }
    }
    const inner = f.op === 'forall' || f.op === 'exists' ? [...bound, f.args[0].name] : bound
    for (const part of parts(f)) {
      const found = check(part, inner, at)
      if (found) return found
    }
  }
  for (const [at, f] of formulas.entries()) {
    const found = check(f, [], at)
    if (found) return found
  }
}
