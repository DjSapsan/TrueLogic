import { parts, type Formula, type Term } from '../contract'

export type Quantified = Extract<Formula, { op: 'forall' | 'exists' }>

const frees = new WeakMap<Formula, string[]>()
/** Variables not bound inside the formula. */
export function free(f: Formula): string[] {
  let names = frees.get(f)
  if (!names) {
    if (f.op === 'pred' || f.op === 'eq') names = f.args.flatMap((t) => (t.op === 'var' ? t.name : []))
    else {
      names = parts(f).flatMap(free)
      if (f.op === 'forall' || f.op === 'exists') names = names.filter((n) => n !== f.args[0].name)
    }
    frees.set(f, (names = [...new Set(names)]))
  }
  return names
}

/** Gives equal formulas one object, so that they can be compared by identity. */
export function interner() {
  const known = new Map<string, Formula>()
  const ids = new Map<Formula, number>()

  /** The parts of `f` must come from here. */
  const make = (f: Formula): Formula => {
    const key =
      f.op === 'atom'
        ? f.name
        : f.op === 'pred' || f.op === 'eq'
          ? [f.op === 'pred' ? f.name : '=', ...f.args.map((t) => t.name)].join(' ')
          : [f.op, 'name' in f ? f.name : '', ...parts(f).map((p) => ids.get(p))].join(' ') +
            (f.op === 'forall' || f.op === 'exists' ? f.args[0].name : '')
    const old = known.get(key)
    if (old) return old
    known.set(key, f)
    ids.set(f, ids.size)
    return f
  }
  const withParts = (f: Formula, args: Formula[]): Formula => {
    if (!args.length) return make(f)
    return make({ op: f.op, args: f.op === 'forall' || f.op === 'exists' ? [f.args[0], ...args] : args } as Formula)
  }
  const replace = (f: Formula, from: string, to: Term): Formula => {
    if (f.op === 'pred' || f.op === 'eq')
      return make({ ...f, args: f.args.map((t) => (t.name === from ? to : t)) } as Formula)
    if ((f.op === 'forall' || f.op === 'exists') && f.args[0].name === from) return f
    return withParts(f, parts(f).map((p) => replace(p, from, to)))
  }

  const used = new Set<string>()
  const pool: string[] = []
  return {
    make,
    not: (f: Formula) => make({ op: 'not', args: [f] }),
    /** `nodes`: all parts of some formulas, parents first. Distinct ones are returned operands first. */
    share(nodes: Formula[]) {
      const shared = new Map<Formula, Formula>()
      for (const f of nodes.toReversed()) {
        shared.set(f, withParts(f, parts(f).map((p) => shared.get(p)!)))
        if ('name' in f) used.add(f.name)
        if (f.op === 'pred' || f.op === 'eq') f.args.forEach((t) => used.add(t.name))
      }
      return { shared, distinct: [...new Set(shared.values())] }
    },
    /** What a quantified formula says about one thing. */
    instance: (f: Quantified, name: string) => replace(f.args[1], f.args[0].name, { op: 'const', name }),
    /** Exchanges one name for another. */
    rename: (f: Formula, from: string, to: string) => replace(f, from, { op: 'const', name: to }),
    /** Name number `i` of those that the shared formulas do not use. */
    fresh(i: number): string {
      for (let n = pool.length; pool.length <= i; n++) {
        const letter = 'abcdefghijklmnopqrstu'[n % 21]!
        const name = n < 21 ? letter : `${letter}${Math.floor(n / 21)}`
        if (!used.has(name) && !pool.includes(name)) pool.push(name)
      }
      return pool[i]!
    },
    used,
  }
}

export type Interner = ReturnType<typeof interner>
