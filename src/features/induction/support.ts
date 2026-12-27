import { parts, type Formula } from '../../contract'

/** An exact fraction, reduced. */
export interface Ratio {
  over: bigint
  under: bigint
}
export interface Support {
  before: Ratio
  /** Null if the premises have probability 0. */
  after: Ratio | null
  /** Whether the premises raise the probability of the conclusion, lower it, or do neither. */
  effect: 1 | -1 | 0
}
export interface Question {
  premises: Formula[]
  conclusion: Formula
  /** Percent, 50 if absent; statements are independent. */
  priors: Record<string, number>
  /** How many things there are besides the named ones. Different names stand for different things. */
  others: number
}
/** `learning`: Carnap’s m*. `static`: his m†. Without predicates they are the same. */
export interface Answer {
  learning: Support
  static: Support
}
export type Refusal = 'large' | 'relations' | 'identity' | 'other'

export const BOUNDS = {
  /** Statements p, q… */
  atoms: 14,
  /** One-place predicates. */
  predicates: 4,
  others: 1000,
  /** Steps of the calculation, a few tens of milliseconds. */
  work: 20_000_000,
}

const KNOWN = new Set<string>(['atom', 'top', 'bottom', 'not', 'and', 'or', 'imp', 'iff', 'pred', 'eq', 'forall', 'exists'])
const inside = (f: Formula): Formula[] => [f, ...parts(f).flatMap(inside)]
const range = (n: number) => Array.from({ length: n }, (_, i) => i)

function gcd(a: bigint, b: bigint) {
  while (b) [a, b] = [b, a % b]
  return a
}
const ratio = (over: bigint, under: bigint): Ratio => {
  const common = gcd(over, under)
  return { over: over / common, under: under / common }
}
const factorial = (n: number) => range(n).reduce((product, i) => product * BigInt(i + 1), 1n)
const choose = (n: number, k: number) =>
  k < 0 || k > n ? 0n : range(Math.min(k, n - k)).reduce((product, i) => (product * BigInt(n - i)) / BigInt(i + 1), 1n)

const ones = (n: number) => {
  n -= (n >>> 1) & 0x55555555
  n = (n & 0x33333333) + ((n >>> 2) & 0x33333333)
  return Math.imul((n + (n >>> 4)) & 0x0f0f0f0f, 0x01010101) >>> 24
}

/**
 * Exact probabilities. A thing is of one of K kinds, which say what predicates it has. What a formula without
 * relations and identity says depends only on the kinds of the named things, on which kinds occur at all, and on
 * the statements. For each choice of kinds for the named things a formula is a column of bits, one for each set of
 * kinds that occur (the low K bits of its place) and each choice of true statements (the bits above).
 */
export function support({ premises, conclusion, priors, others }: Question): Answer | Refusal {
  const formulas = [...premises, conclusion]
  const all = formulas.flatMap(inside)
  if (all.some((f) => !KNOWN.has(f.op))) return 'other'
  if (all.some((f) => f.op === 'eq')) return 'identity'
  if (all.some((f) => f.op === 'pred' && f.args.length > 1)) return 'relations'
  const names = <T extends string>(list: T[]) => [...new Set(list)].sort()
  const atoms = names(all.flatMap((f) => (f.op === 'atom' ? f.name : [])))
  const predicates = names(all.flatMap((f) => (f.op === 'pred' ? f.name : [])))
  const things = names(all.flatMap((f) => (f.op === 'pred' ? f.args : [])).flatMap((a) => (a.op === 'const' ? a.name : [])))
  if (atoms.length > BOUNDS.atoms || predicates.length > BOUNDS.predicates || others > BOUNDS.others) return 'large'
  // something exists
  others = Math.max(others, things.length ? 0 : 1)
  const size = things.length + others
  const kinds = 2 ** predicates.length
  const bits = kinds + atoms.length
  if (bits > 20) return 'large'
  const words = Math.max(1, 2 ** (bits - 5))
  const choices = kinds ** things.length
  const cases = 2 ** atoms.length

  /** The places where bit number `i` is set. */
  const places = (i: number) =>
    new Int32Array(words).map((_, w) => (i < 5 ? [0xaaaaaaaa, 0xcccccccc, 0xf0f0f0f0, 0xff00ff00, 0xffff0000][i]! : (w >> (i - 5)) & 1 ? -1 : 0))
  const occurs = range(kinds).map(places)
  const same = (value: boolean) => new Int32Array(words).fill(value ? -1 : 0)
  const [never, always] = [same(false), same(true)]
  const merge = (a: Int32Array, b: Int32Array, with_: (a: number, b: number) => number) => a.map((x, i) => with_(x, b[i]!))

  type Kinds = Record<string, number>
  let work = choices * (300 + words * (formulas.length + 3 * kinds) + 3 * cases * kinds)
  /** The column of a formula, worked out once for each choice of kinds for the terms in it. */
  const compile = (f: Formula): { terms: string[]; column(at: Kinds): Int32Array } => {
    const inner = parts(f).map(compile)
    const terms =
      f.op === 'pred'
        ? [f.args[0]!.name]
        : names(inner.flatMap((p) => p.terms)).filter((name) => !((f.op === 'forall' || f.op === 'exists') && f.args[0].name === name))
    work += kinds ** terms.length * words * (f.op === 'forall' || f.op === 'exists' ? 2 * kinds : 1)
    const calculate = (at: Kinds): Int32Array => {
      const [a, b] = f.op === 'forall' || f.op === 'exists' ? [] : (inner.map((p) => p.column(at)) as [Int32Array, Int32Array])
      switch (f.op) {
        case 'atom':
          return places(kinds + atoms.indexOf(f.name))
        case 'pred':
          return (at[f.args[0]!.name]! >> predicates.indexOf(f.name)) & 1 ? always : never
        case 'forall':
          return occurs.reduce((sum, o, kind) => merge(sum, merge(o, inner[0]!.column({ ...at, [f.args[0].name]: kind }), (x, y) => ~x | y), (x, y) => x & y), always)
        case 'exists':
          return occurs.reduce((sum, o, kind) => merge(sum, merge(o, inner[0]!.column({ ...at, [f.args[0].name]: kind }), (x, y) => x & y), (x, y) => x | y), never)
        case 'not':
          return a!.map((x) => ~x)
        case 'and':
          return merge(a!, b!, (x, y) => x & y)
        case 'or':
          return merge(a!, b!, (x, y) => x | y)
        case 'imp':
          return merge(a!, b!, (x, y) => ~x | y)
        case 'iff':
          return merge(a!, b!, (x, y) => ~(x ^ y))
        default:
          return f.op === 'top' ? always : never
      }
    }
    const known: Int32Array[] = []
    return { terms, column: (at) => (known[terms.reduce((n, name) => n * kinds + at[name]!, 0)] ??= calculate(at)) }
  }
  const compiled = formulas.map(compile)
  if (!(work <= BOUNDS.work)) return 'large'

  /** The places where a given number of kinds occur. */
  const numbers = range(kinds + 1).map((n) => new Int32Array(words))
  for (let place = 0; place < 2 ** bits; place++) numbers[ones(place & (2 ** kinds - 1))]![place >> 5]! |= 1 << (place & 31)

  /** By how many named things share a kind, then by how many kinds only others have, then by case: numbers of places. */
  const tallies = new Map<string, { counts: number[]; hits: Float64Array[][] }>()
  const step = Math.max(1, 2 ** (kinds - 5))
  const hold = [new Int32Array(words), new Int32Array(words), new Int32Array(words)] as const
  for (let choice = 0; choice < choices; choice++) {
    const at: Kinds = {}
    const counts = Array<number>(kinds).fill(0)
    things.forEach((name, i) => counts[(at[name] = Math.floor(choice / kinds ** i) % kinds)]!++)
    const taken = counts.filter(Boolean).sort((a, b) => a - b)
    const key = taken.join()
    let tally = tallies.get(key)
    if (!tally) tallies.set(key, (tally = { counts: taken, hits: hold.map(() => range(kinds - taken.length + 1).map(() => new Float64Array(cases))) }))
    const [given, both, claim] = hold
    const own = counts.flatMap((n, kind) => (n ? [occurs[kind]!] : []))
    const columns = compiled.map((f) => f.column(at))
    for (let w = 0; w < words; w++) {
      let possible = -1
      for (const o of own) possible &= o[w]!
      claim[w] = possible & columns.at(-1)![w]!
      for (let i = 0; i < premises.length; i++) possible &= columns[i]![w]!
      given[w] = possible
      both[w] = possible & claim[w]!
    }
    hold.forEach((column, i) =>
      tally.hits[i]!.forEach((hits, extra) => {
        const wanted = numbers[taken.length + extra]!
        for (let c = 0; c < cases; c++) {
          if (kinds < 5) {
            const from = c * 2 ** kinds
            hits[c]! += ones(((column[from >> 5]! & wanted[from >> 5]!) >>> (from & 31)) & (2 ** 2 ** kinds - 1))
          } else for (let w = c * step; w < (c + 1) * step; w++) hits[c]! += ones(column[w]! & wanted[w]!)
        }
      }),
    )
  }

  // to a thousandth of a percent
  const odds = atoms.map((name) => BigInt(Math.round((priors[name] ?? 50) * 1000)))
  /** Adds up the cases by how probable their statements are, last statement first as it is the highest bit. */
  const expected = (values: bigint[]) =>
    odds.reduceRight((sums, p) => range(sums.length / 2).map((i) => (100_000n - p) * sums[i]! + p * sums[i + sums.length / 2]!), values)[0]!
  /** `weigh`: the measure of all states with these counts of named things and so many kinds that only others have. */
  const measure = (weigh: (counts: number[], extra: number) => bigint, total: bigint): Support => {
    const sums = range(cases).map(() => [0n, 0n, 0n] as [bigint, bigint, bigint])
    for (const { counts, hits } of tallies.values())
      for (let extra = 0; extra < hits[0]!.length; extra++) {
        const weight = weigh(counts, extra)
        if (weight) hits.forEach((list, i) => list[extra]!.forEach((n, c) => n && (sums[c]![i]! += weight * BigInt(n))))
      }
    const [given, both, claim] = [0, 1, 2].map((i) => expected(sums.map((s) => s[i]!))) as [bigint, bigint, bigint]
    total *= 100_000n ** BigInt(atoms.length)
    const change = both * total - given * claim
    return { before: ratio(claim, total), after: given ? ratio(both, given) : null, effect: change > 0n ? 1 : change < 0n ? -1 : 0 }
  }
  return {
    // All ways to say how many things are of each kind weigh the same, shared among the states that fit them.
    learning: measure(
      (counts, extra) => counts.reduce((product, n) => product * factorial(n), choose(size + counts.length - 1, others - extra)),
      (choose(size + kinds - 1, kinds - 1) * factorial(size)) / factorial(others),
    ),
    // All states weigh the same: count the ways to give others these kinds, leaving out none that only they have.
    static: measure(
      (counts, extra) =>
        range(extra + 1).reduce((sum, i) => sum + (i % 2 ? -1n : 1n) * choose(extra, i) * BigInt(counts.length + extra - i) ** BigInt(others), 0n),
      BigInt(kinds) ** BigInt(size),
    ),
  }
}

/** “80%”, never rounded to certainty. */
export function percent({ over, under }: Ratio): string {
  const tenths = Number((2000n * over + under) / (2n * under))
  if (over && !tenths) return '< 0.1%'
  if (over < under && tenths === 1000) return '> 99.9%'
  return `${tenths / 10}%`
}
/** The fraction, if it is short. */
export const fraction = ({ over, under }: Ratio): string => {
  const text = `${over}/${under}`
  return under > 1n && text.length <= 9 ? text : ''
}
