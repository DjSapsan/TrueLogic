import { parts, type Formula, type Logic, type Term, type TruthValue } from '../contract'
import { free, type Interner } from './intern'
import { satisfy } from './sat'

/** Things are 0, 1, …; `facts` holds true atoms such as `p`, `F 0` and `R 0 1`. */
export interface World {
  size: number
  constants: Record<string, number>
  facts: Set<string>
}
type Places = Record<string, number>

const CLAUSES = 200_000

/** Calls `work` once for each formula and each choice of things for its free variables; throws 'timeout' if that takes too long. */
function remember<T>(work: (f: Formula, at: Places) => T, deadline = Infinity) {
  const known = new Map<Formula, Map<string, T>>()
  let count = 0
  return (f: Formula, at: Places = {}): T => {
    let values = known.get(f)
    if (!values) known.set(f, (values = new Map()))
    const key = free(f).map((v) => at[v]).join()
    if (!values.has(key)) {
      if (++count % 1024 === 0 && performance.now() > deadline) throw 'timeout'
      values.set(key, work(f, at))
    }
    return values.get(key)!
  }
}

export function evaluator({ size, constants, facts }: World, deadline?: number) {
  const thing = (t: Term, at: Places) => (t.op === 'var' ? at[t.name] : constants[t.name])!
  const value = remember((f, at): boolean => {
    switch (f.op) {
      case 'atom':
        return facts.has(f.name)
      case 'top':
        return true
      case 'bottom':
        return false
      case 'pred':
        return facts.has([f.name, ...f.args.map((t) => thing(t, at))].join(' '))
      case 'eq':
        return thing(f.args[0], at) === thing(f.args[1], at)
      case 'forall':
      case 'exists': {
        const [{ name }, body] = f.args
        for (let i = 0; i < size; i++) if (value(body, { ...at, [name]: i }) === (f.op === 'exists')) return f.op === 'exists'
        return f.op === 'forall'
      }
      case 'not':
        return !value(f.args[0], at)
      case 'and':
        return value(f.args[0], at) && value(f.args[1], at)
      case 'or':
        return value(f.args[0], at) || value(f.args[1], at)
      case 'imp':
        return !value(f.args[0], at) || value(f.args[1], at)
      case 'iff':
        return value(f.args[0], at) === value(f.args[1], at)
      case 'box':
      case 'diamond':
        throw new Error(f.op)
    }
  }, deadline)
  return value as (f: Formula) => boolean
}

type Middle = NonNullable<Logic['middle']>

/**
 * With a third truth value: `F 0` among the facts means true, only `F' 0` means the third value, neither of them false.
 * Values are those of the strong Kleene tables; identity is true or false.
 */
export function threeValuedEvaluator(world: World, middle: Middle) {
  const VALUES: TruthValue[] = [false, middle, true]
  const { size, constants, facts } = world
  const thing = (t: Term, at: Places) => (t.op === 'var' ? at[t.name] : constants[t.name])!
  const rank = remember((f, at): number => {
    if (f.op === 'atom' || f.op === 'pred') {
      const rest = f.op === 'pred' ? f.args.map((t) => ` ${thing(t, at)}`).join('') : ''
      return facts.has(f.name + rest) ? 2 : facts.has(`${f.name}'${rest}`) ? 1 : 0
    }
    if (f.op === 'forall' || f.op === 'exists') {
      const [{ name }, body] = f.args
      const all = Array.from({ length: size }, (_, i) => rank(body, { ...at, [name]: i }))
      return f.op === 'forall' ? Math.min(...all) : Math.max(...all)
    }
    const [a, b] = parts(f).map((p) => rank(p, at)) as [number, number]
    switch (f.op) {
      case 'eq':
        return thing(f.args[0], at) === thing(f.args[1], at) ? 2 : 0
      case 'top':
        return 2
      case 'bottom':
        return 0
      case 'not':
        return 2 - a
      case 'and':
        return Math.min(a, b)
      case 'or':
        return Math.max(a, b)
      case 'imp':
        return Math.max(2 - a, b)
      case 'iff':
        return Math.min(Math.max(2 - a, b), Math.max(2 - b, a))
      case 'box':
      case 'diamond':
        throw new Error(f.op)
    }
  })
  return (f: Formula): TruthValue => VALUES[rank(f)]!
}

/** Says in classical terms that a formula is true, or false, in a logic with a third value; reads facts as above. */
export function translator({ make, not }: Pick<Interner, 'make' | 'not'>, middle: Middle) {
  const known = [new Map<Formula, Formula>(), new Map<Formula, Formula>()]
  const say = (f: Formula, sign = true): Formula => {
    const memo = known[Number(sign)]!
    if (!memo.has(f)) memo.set(f, work(f, sign))
    return memo.get(f)!
  }
  const work = (f: Formula, sign: boolean): Formula => {
    const both = (a: Formula, b: Formula) => make({ op: sign ? 'and' : 'or', args: [a, b] })
    const either = (a: Formula, b: Formula) => make({ op: sign ? 'or' : 'and', args: [a, b] })
    switch (f.op) {
      case 'atom':
      case 'pred': {
        // at least the third value
        const some = make({ op: 'or', args: [f, make({ ...f, name: `${f.name}'` })] })
        if (sign) return middle === 'both' ? some : f
        return not(middle === 'both' ? f : some)
      }
      case 'top':
      case 'bottom':
      case 'eq':
        return sign ? f : not(f)
      case 'not':
        return say(f.args[0], !sign)
      case 'and':
        return both(say(f.args[0], sign), say(f.args[1], sign))
      case 'or':
        return either(say(f.args[0], sign), say(f.args[1], sign))
      case 'imp':
        return either(say(f.args[0], !sign), say(f.args[1], sign))
      case 'iff':
        return both(either(say(f.args[0], !sign), say(f.args[1], sign)), either(say(f.args[1], !sign), say(f.args[0], sign)))
      case 'forall':
      case 'exists':
        return make({ op: (f.op === 'forall') === sign ? 'forall' : 'exists', args: [f.args[0], say(f.args[1], sign)] })
      case 'box':
      case 'diamond':
        throw new Error(f.op)
    }
  }
  return say
}

/**
 * A world of exactly `size` things where all `truths` hold, or why none was found: null means there is none.
 * Writing out the quantifiers may go on until `end`, as beginning again would cost more.
 */
export function findWorld(truths: Formula[], constants: string[], size: number, deadline: number, end = deadline): World | null | 'timeout' | 'large' {
  let count = 1
  const YES = 1
  const clauses = [[YES]]
  const primary = new Map<string, number>()
  const things = Array.from({ length: size }, (_, i) => i)

  const add = (...clause: number[]) => {
    clauses.push(clause)
    if (clauses.length > CLAUSES) throw 'large'
    if (clauses.length % 1024 === 0 && performance.now() > deadline) throw 'timeout'
  }
  const fact = (key: string) => {
    if (!primary.has(key)) primary.set(key, ++count)
    return primary.get(key)!
  }
  const all = (literals: number[]): number => {
    const rest = [...new Set(literals)].filter((l) => l !== YES)
    if (rest.includes(-YES)) return -YES
    if (rest.length < 2) return rest[0] ?? YES
    const gate = ++count
    for (const l of rest) add(-gate, l)
    add(gate, ...rest.map((l) => -l))
    return gate
  }
  const any = (literals: number[]) => -all(literals.map((l) => -l))
  const same = (a: number, b: number): number => {
    if (Math.abs(a) === YES) return a > 0 ? b : -b
    if (Math.abs(b) === YES) return b > 0 ? a : -a
    const gate = ++count
    add(-gate, -a, b)
    add(-gate, a, -b)
    add(gate, a, b)
    add(gate, -a, -b)
    return gate
  }
  /** What `literal` gives for the things that the terms stand for. */
  const about = (terms: Term[], at: Places, literal: (things: number[]) => number): number => {
    const names = [...new Set(terms.flatMap((t) => (t.op === 'const' ? t.name : [])))]
    if (!names.length) return literal(terms.map((t) => at[t.name]!))
    const gate = ++count
    const choose = (i: number, chosen: Places, unless: number[]) => {
      const name = names[i]
      if (name !== undefined) {
        for (const n of things) choose(i + 1, { ...chosen, [name]: n }, [...unless, -fact(`${name}@${n}`)])
        return
      }
      const l = literal(terms.map((t) => (t.op === 'var' ? at : chosen)[t.name]!))
      add(...unless, -gate, l)
      add(...unless, gate, -l)
    }
    choose(0, {}, [])
    return gate
  }
  const ground = remember((f, at): number => {
    switch (f.op) {
      case 'atom':
        return fact(f.name)
      case 'top':
        return YES
      case 'bottom':
        return -YES
      case 'pred':
        return about(f.args, at, (n) => fact([f.name, ...n].join(' ')))
      case 'eq':
        return about(f.args, at, ([a, b]) => (a === b ? YES : -YES))
      case 'box':
      case 'diamond':
        throw new Error(f.op)
      case 'forall':
      case 'exists':
        return (f.op === 'forall' ? all : any)(things.map((n) => ground(f.args[1], { ...at, [f.args[0].name]: n })))
    }
    const [a, b] = parts(f).map((p) => ground(p, at)) as [number, number]
    return { not: () => -a, and: () => all([a, b]), or: () => any([a, b]), imp: () => any([-a, b]), iff: () => same(a, b) }[f.op]()
  }, end)

  try {
    // Every name stands for one thing. Things are alike, so each name takes at most the first unnamed one.
    constants.forEach((name, i) => {
      const choice = things.map((n) => fact(`${name}@${n}`))
      add(...choice)
      choice.forEach((a, n) => {
        choice.slice(n + 1).forEach((b) => add(-a, -b))
        if (n) add(-a, ...constants.slice(0, i).map((earlier) => fact(`${earlier}@${n - 1}`)))
      })
    })
    for (const f of truths) add(ground(f))
  } catch (reason) {
    if (reason === 'large' || reason === 'timeout') return reason
    throw reason
  }
  const values = satisfy(count, clauses, [...primary.values()], deadline)
  if (!values) return values === null ? null : 'timeout'
  const world: World = { size, constants: {}, facts: new Set() }
  for (const [key, v] of primary) {
    if (!values[v]) continue
    const [name, thing] = key.split('@') as [string, string?]
    if (thing === undefined) world.facts.add(key)
    else world.constants[name] = Number(thing)
  }
  return world
}

/**
 * A number of things such that `claims`, if they hold in any world, hold in one of at most that size; undefined if none
 * is known. The smaller of two:
 * - If only one-place predicates (and identity) occur: enough things of each kind.
 * - If nothing is said to exist for each thing: the constants and one witness for each ∃. Such claims still hold when
 *   all other things are taken away, because what holds of everything holds of everything that is left.
 */
export function enough(claims: Formula[], constants: string[]): number | undefined {
  const all = new Set(claims)
  for (const f of all) parts(f).forEach((g) => all.add(g))
  // `F` and `F'` of a third truth value tell three kinds apart, not four.
  let kinds = 1
  const variables = new Set<string>()
  const predicates = new Set<string>()
  let identity = false
  for (const f of all) {
    if (f.op === 'pred' && !predicates.has(f.name)) {
      predicates.add(f.name)
      kinds *= f.args.length > 1 ? Infinity : f.name.endsWith("'") ? 1.5 : 2
    }
    if (f.op === 'eq') identity = true
    if (f.op === 'forall' || f.op === 'exists') variables.add(f.args[0].name)
  }

  const known = [new Map<Formula, number>(), new Map<Formula, number>()]
  /** How many things show that a formula is true, or false, whatever else there is. */
  const witnesses = (f: Formula, sign: boolean): number => {
    const memo = known[Number(sign)]!
    if (!memo.has(f)) memo.set(f, count(f, sign))
    return memo.get(f)!
  }
  const count = (f: Formula, sign: boolean): number => {
    if (f.op === 'forall' || f.op === 'exists') {
      const inner = witnesses(f.args[1], sign)
      return (f.op === 'exists') === sign ? inner + 1 : inner && Infinity
    }
    const [a, b] = parts(f) as [Formula, Formula]
    switch (f.op) {
      case 'not':
        return witnesses(a, !sign)
      case 'and':
      case 'or':
        return (f.op === 'and') === sign ? witnesses(a, sign) + witnesses(b, sign) : Math.max(witnesses(a, sign), witnesses(b, sign))
      case 'imp':
        return sign ? Math.max(witnesses(a, false), witnesses(b, true)) : witnesses(a, true) + witnesses(b, false)
      case 'iff':
        return Math.max(witnesses(a, true) + witnesses(b, sign), witnesses(a, false) + witnesses(b, !sign))
      default:
        return 0
    }
  }
  const named = constants.length + claims.reduce((n, f) => n + witnesses(f, true), 0)
  const bound = Math.min(Math.max(1, named), identity ? (variables.size && variables.size * kinds) + constants.length : kinds)
  return bound < Infinity ? bound : undefined
}

/** More things than the ordered search would try. */
const CROWD = 24
/** Choices of things for nested quantifiers that one look at a world may take. */
const CHOICES = 100_000

/** Changes random worlds bit by bit so that more and more of `truths` hold (Monte Carlo): finds one by luck or not at all. */
export function wander(truths: Formula[], constants: string[], quantified: boolean, deadline: number, random = Math.random): World | undefined {
  const below = (n: number) => Math.floor(random() * n)
  const claims: Formula[] = []
  const places = new Map<string, number>()
  const depths = new Map<Formula, number>()
  /** How deep quantifiers are nested. */
  const collect = (f: Formula): number => {
    if (f.op === 'atom') places.set(f.name, 0)
    if (f.op === 'pred') places.set(f.name, f.args.length)
    if (!depths.has(f)) depths.set(f, Math.max(0, ...parts(f).map(collect)) + Number(f.op === 'forall' || f.op === 'exists'))
    return depths.get(f)!
  }
  const split = (f: Formula): void => (f.op === 'and' ? f.args.forEach(split) : void claims.push(f))
  truths.forEach(split)
  const crowd = Math.min(CROWD, Math.floor(CHOICES ** (1 / Math.max(0, ...truths.map(collect)))))
  const names = [...places.keys()]

  while (performance.now() < deadline) {
    const size = quantified ? 1 + below(crowd) : 1
    let world: World = { size, constants: Object.fromEntries(constants.map((c) => [c, below(size)])), facts: new Set() }
    let missed = Infinity
    for (let idle = 0; idle < 400 && performance.now() < deadline; idle++) {
      const next: World = missed === Infinity ? world : { size, constants: { ...world.constants }, facts: new Set(world.facts) }
      if (missed < Infinity) {
        const i = below(constants.length + names.length)
        const name = names[i - constants.length]
        if (name === undefined) next.constants[constants[i]!] = below(size)
        else {
          const fact = [name, ...Array.from({ length: places.get(name)! }, () => below(size))].join(' ')
          if (!next.facts.delete(fact)) next.facts.add(fact)
        }
      }
      const holds = evaluator(next, deadline)
      let count: number
      try {
        count = claims.filter((f) => !holds(f)).length
      } catch (reason) {
        if (reason === 'timeout') return
        throw reason
      }
      if (!count) return next
      if (count > missed) continue
      if (count < missed) idle = 0
      ;[world, missed] = [next, count]
    }
    if (!constants.length && !names.length && !quantified) return
  }
}
