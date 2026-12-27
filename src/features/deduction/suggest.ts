import { parts, symbolsIn, type Formula, type Term } from '../../contract'
import { around, BOTTOM, checkLine, constants, instance, key, match, not, RULES, same, type Checked, type Line, type OwnRule, type Rule, type Terms } from './check'

export interface Situation {
  lines: Line[]
  checked: Checked[]
  premises: Formula[]
  goal: Formula | null
  terms: Terms
  own: OwnRule[]
  /** How many subproofs are open. */
  depth: number
  /** Places of the chosen lines. */
  chosen: number[]
}

const orders = <T>(items: T[]): T[][] => (items.length < 2 ? [items] : items.flatMap((item, i) => orders(items.toSpliced(i, 1)).map((rest) => [item, ...rest])))
/** Exchanges a name, everywhere or only at one of its places. */
const rename = (f: Formula, from: string, to: Term, only = -1): Formula => {
  let n = 0
  const walk = (g: Formula): Formula => {
    if (g.op === 'pred' || g.op === 'eq')
      return { ...g, args: g.args.map((a) => (a.op === 'const' && a.name === from && (only < 0 || n++ === only) ? to : a)) } as Formula
    const inner = parts(g).map(walk)
    return inner.length ? ({ ...g, args: g.op === 'forall' || g.op === 'exists' ? [g.args[0], ...inner] : inner } as Formula) : g
  }
  return walk(f)
}

/** The first of these letters, with or without a number, that nothing uses yet. */
function unused(letters: string, formulas: Formula[]): string {
  const text = formulas.map(key).join()
  for (let n = 0; ; n++) for (const letter of letters) if (!text.includes(`"${letter}${n || ''}"`)) return `${letter}${n || ''}`
}

export class Suggestions {
  /** Known names, then a new one. */
  readonly names: string[]
  /** Formulas the argument is made of; quantified ones also as said of the known things. */
  readonly pool: Formula[]
  readonly #all: Formula[]
  readonly #chain: number[]

  constructor(readonly s: Situation) {
    const { lines, checked, goal, premises, depth } = s
    this.#all = [...premises, ...(goal ? [goal] : []), ...lines.map((l) => l.formula)]
    this.#chain = around(checked, depth)
    const known = constants(this.#all)
    this.names = [...new Set(known), ...(s.terms.firstOrder ? [unused('abcdefghijklmnopqrstu', this.#all)] : [])]
    const names = (known.length ? this.names.slice(0, -1) : this.names).slice(0, 4)
    const pool = new Map<string, Formula>()
    const collect = (f: Formula) => {
      if (pool.size >= 60 || pool.has(key(f))) return
      pool.set(key(f), f)
      if (f.op === 'forall' || f.op === 'exists') names.forEach((name) => collect(instance(f.args[1], f.args[0].name, name)))
      else parts(f).forEach(collect)
    }
    for (const f of [...(goal ? [goal] : []), ...premises]) collect(f)
    this.pool = [...pool.values()]
  }

  #fresh = () => this.names.at(-1)!
  #inScope = (n: number, chain = this.#chain) => !this.s.checked[n]!.problem && this.s.checked[n]!.within.every((m, i) => chain[i] === m)

  #result(line: Line): Checked {
    // ending a subproof does not depend on what came after it
    const { lines, checked, premises, terms } = this.s
    return checkLine(line, lines, checked, premises, terms)
  }

  /** Subproofs that can be cited: the innermost open one, which that ends, and ended ones. */
  #subproofs(): { start: number; ends: number[]; depth: number }[] {
    const { lines, checked, depth } = this.s
    const chain = this.#chain
    return lines.flatMap((l, start) => {
      if (l.rule !== 'assume' || checked[start]!.problem) return []
      const { within } = checked[start]!
      const open = start === chain.at(-1)
      const outer = within.slice(0, -1)
      if (!open && (chain.includes(start) || !outer.every((n, i) => chain[i] === n))) return []
      const ends = lines.flatMap((_, i) => (!checked[i]!.problem && checked[i]!.within.join() === within.join() ? i : []))
      return [{ start, ends, depth: open ? depth - 1 : depth }]
    })
  }

  /** What each rule could cite, given the chosen lines, and at which depth the result stands. */
  #citations(rule: Rule, own?: OwnRule): { from: number[]; depth: number }[] {
    const { lines, checked, depth, chosen } = this.s
    const usable = chosen.every((n) => this.#inScope(n))
    const subproofs = this.#subproofs()
    const at = (where: number) => this.#chain.slice(0, where)
    /** The chosen line of a subproof, or else its last one. */
    const end = ({ start, ends }: { start: number; ends: number[] }) => {
      const open = start === this.#chain.at(-1)
      return chosen.length === 1 && (ends.includes(chosen[0]!) || (open && usable)) ? chosen[0]! : open ? ends.at(-1)! : undefined
    }
    if (rule === 'imp-intro' || rule === 'not-intro')
      return subproofs.flatMap((s) => {
        const last = end(s)
        return last === undefined ? [] : [{ from: [s.start, last], depth: s.depth }]
      })
    /** Lines with this connective that can be cited: the chosen ones, or any if none is chosen. */
    const sources = (op: Formula['op'], where: number) => {
      const all = lines.flatMap((l, i) => (l.formula.op === op && this.#inScope(i, at(where)) ? i : []))
      const mine = all.filter((i) => chosen.includes(i))
      return mine.length ? mine : all
    }
    /** The chosen lines of a subproof, or else all. */
    const endings = ({ start, ends }: { start: number; ends: number[] }) => {
      const mine = ends.filter((n) => n !== start && chosen.includes(n))
      return mine.length ? mine : ends
    }
    if (rule === 'exists-elim')
      return subproofs.flatMap((s) => sources('exists', s.depth).flatMap((d) => endings(s).map((e) => ({ from: [d, s.start, e], depth: s.depth })))).reverse()
    if (rule === 'or-elim') {
      const found: { from: number[]; depth: number }[] = []
      for (const where of [depth - 1, depth])
        for (const d of where < 0 ? [] : sources('or', where)) {
          const [left, right] = parts(lines[d]!.formula) as [Formula, Formula]
          const cases = (f: Formula) => subproofs.filter((s) => same(lines[s.start]!.formula, f) && (s.depth === where || (s.depth === depth && checked[s.start]!.within.length === where + 1)))
          for (const p of cases(left))
            for (const q of cases(right))
              for (const e of endings(p).slice(-20)) for (const g of endings(q).slice(-20)) if (same(lines[e]!.formula, lines[g]!.formula)) found.push({ from: [d, p.start, e, q.start, g], depth: where })
        }
      return found.reverse()
    }
    const size = rule === 'own' ? own!.premises.length : RULES[rule]
    return usable && chosen.length === size && size < 6 ? orders(chosen).map((from) => ({ from, depth })) : []
  }

  /** Formulas that a rule may give. Not all are right: the checker decides. */
  #results(rule: Rule, cited: Formula[], own?: OwnRule): Formula[] {
    const [a, b] = cited as [Formula, Formula]
    const { goal, terms } = this.s
    const both = (op: 'and' | 'or' | 'imp' | 'iff', f: Formula, g: Formula): Formula => ({ op, args: [f, g] })
    const same2 = (name: string): Formula => ({ op: 'eq', args: [{ op: 'const', name }, { op: 'const', name }] })
    switch (rule) {
      case 'and-intro':
        return [both('and', a, b)]
      case 'and-elim':
        return a.op === 'and' ? a.args : []
      case 'or-intro':
        return [...this.pool.filter((f) => f.op === 'or'), ...this.pool.flatMap((f) => [both('or', a, f)])]
      case 'or-elim':
        return [cited[2]!]
      case 'imp-intro':
        return [both('imp', a, b)]
      case 'imp-elim':
        return a.op === 'imp' ? [a.args[1]] : []
      case 'not-intro':
        return [not(a)]
      case 'not-elim':
        return [BOTTOM]
      case 'iff-intro':
        return a.op === 'imp' ? [both('iff', ...a.args)] : []
      case 'iff-elim':
        return a.op === 'iff' ? [both('imp', a.args[0], a.args[1]), both('imp', a.args[1], a.args[0])] : []
      case 'top-intro':
        return this.#all.some((f) => key(f).includes('"op":"top"')) ? [{ op: 'top' }] : []
      case 'ex-falso':
        return a.op === 'bottom' ? this.pool : []
      case 'double-negation':
        return a.op === 'not' ? parts(a.args[0]) : []
      case 'modus-tollens':
        return a.op === 'imp' ? [not(a.args[0])] : []
      case 'disjunctive-syllogism':
        return a.op === 'or' ? a.args : []
      case 'forall-elim':
        return a.op === 'forall' ? this.names.map((name) => instance(a.args[1], a.args[0].name, name)) : []
      case 'exists-intro':
      case 'forall-intro': {
        if (!terms.firstOrder) return []
        const x: Term = { op: 'var', name: unused('xyzvw', [a]) }
        const op = rule === 'exists-intro' ? 'exists' : 'forall'
        const quantify = (body: Formula): Formula => ({ op, args: [x, body] })
        const times = (name: string) => key(a).split(`"name":"${name}"`).length - 1
        return [
          ...(goal ? [goal] : []).concat(this.pool).filter((f) => f.op === op),
          ...constants([a]).flatMap((name) => [
            quantify(rename(a, name, x)),
            ...(op === 'exists' && times(name) > 1 && times(name) < 4 ? Array.from({ length: times(name) }, (_, i) => quantify(rename(a, name, x, i))) : []),
          ]),
        ]
      }
      case 'exists-elim':
        return [cited[2]!]
      case 'eq-intro':
        return terms.firstOrder && this.#all.some((f) => key(f).includes('"op":"eq"')) ? this.names.slice(0, -1).map(same2) : []
      case 'eq-symmetry':
        return a.op === 'eq' ? [{ op: 'eq', args: [a.args[1], a.args[0]] }] : []
      case 'eq-elim':
        return a.op === 'eq' ? [rename(b, a.args[0].name, a.args[1]), rename(b, a.args[1].name, a.args[0])] : []
      case 'own': {
        const letters = new Map<string, Formula>()
        if (!own!.premises.every((p, i) => match(p, cited[i]!, letters))) return []
        const open = symbolsIn([own!.conclusion]).map((x) => x.symbol).filter((x) => !letters.has(x))
        const fill = (f: Formula, one?: Formula): Formula => (f.op === 'atom' ? (letters.get(f.name) ?? one!) : parts(f).length ? ({ ...f, args: parts(f).map((p) => fill(p, one)) } as Formula) : f)
        return open.length ? this.pool.flatMap((f) => (open.length === 1 ? [f, fill(own!.conclusion, f)] : [f])) : [fill(own!.conclusion)]
      }
      default:
        return []
    }
  }

  /** Lines that may come next, or those with one wanted formula: the goal first, what may be anything last. */
  steps(wanted?: Formula): Line[] {
    const { lines, own } = this.s
    const found = new Map<string, Line>()
    const known = new Set(lines.flatMap((l, i) => (this.#inScope(i) ? key(l.formula) : [])))
    const rules: [Rule, OwnRule?][] = [
      ...(Object.keys(RULES) as Rule[]).filter((r) => r !== 'own' && r !== 'premise' && r !== 'assume').map((r): [Rule] => [r]),
      ...own.map((o): [Rule, OwnRule] => ['own', o]),
    ]
    for (const [rule, mine] of rules)
      for (const { from, depth } of this.#citations(rule, mine))
        for (const formula of wanted ? [wanted] : this.#results(rule, from.map((n) => lines[n]!.formula), mine)) {
          const line: Line = { formula, rule, from, depth, ...(mine && { own: mine }) }
          const id = [rule, mine?.name, depth, key(formula)].join(' ')
          if (found.has(id) || (!wanted && depth === this.s.depth && known.has(key(formula))) || this.#result(line).problem) continue
          found.set(id, line)
        }
    const { goal } = this.s
    const late = ({ rule, formula }: Line) => (goal && same(formula, goal) ? 0 : rule === 'or-intro' || rule === 'ex-falso' ? 2 : 1)
    return [...found.values()].sort((a, b) => late(a) - late(b))
  }

  /** Assumptions worth making, the likeliest first. `source`: the line whose cases or witness they are for. */
  assumptions(wanted?: Formula): { line: Line; source?: number }[] {
    const { lines, checked, goal, terms, depth, chosen } = this.s
    const chain = this.#chain
    const offers: { formula: Formula; depth: number; source?: number }[] = []
    if (wanted) offers.push({ formula: wanted, depth: depth + 1 })
    else {
      const assumed = (where: number, chain: number[]) =>
        lines.flatMap((l, i) => (l.rule === 'assume' && checked[i]!.within.length === where && checked[i]!.within.slice(0, -1).every((n, j) => chain[j] === n) ? key(l.formula) : []))
      lines.forEach((l, i) => {
        if (chosen.length && !chosen.includes(i)) return
        const f = l.formula
        if (f.op === 'or') {
          // the second case stands beside the first, which that ends
          const open = chain.at(-1)
          const beside = open !== undefined && f.args.some((g) => same(g, lines[open]!.formula)) && this.#inScope(i, chain.slice(0, -1))
          if (!beside && (!this.#inScope(i) || chain.some((n) => f.args.some((g) => same(g, lines[n]!.formula))))) return
          const where = beside ? depth : depth + 1
          const done = assumed(where, chain)
          for (const formula of f.args) if (!done.includes(key(formula))) offers.push({ formula, depth: where, source: i })
        }
        if (f.op === 'exists' && this.#inScope(i)) {
          const said = chain.some((n) => constants([f, lines[n]!.formula]).some((name) => same(instance(f.args[1], f.args[0].name, name), lines[n]!.formula)))
          if (!said) offers.push({ formula: instance(f.args[1], f.args[0].name, this.#fresh()), depth: depth + 1, source: i })
        }
      })
      let aim = goal
      while (aim?.op === 'forall') aim = instance(aim.args[1], aim.args[0].name, this.#fresh())
      const aims = aim ? [...(aim.op === 'imp' ? [aim.args[0]] : aim.op === 'iff' ? aim.args : aim.op === 'not' ? [aim.args[0]] : []), ...(terms.classical ? [not(aim)] : [])] : []
      for (const formula of [...aims, ...this.pool.filter((f) => !goal || !same(f, goal)), ...(goal ? [goal] : [])]) offers.push({ formula, depth: depth + 1 })
    }
    const known = new Set(wanted ? [] : chain.map((n) => key(lines[n]!.formula)))
    const found = new Map<string, { line: Line; source?: number }>()
    for (const { formula, depth, source } of offers) {
      const line: Line = { formula, rule: 'assume', from: [], depth }
      if (!found.has(key(formula)) && (!known.has(key(formula)) || source !== undefined) && !this.#result(line).problem) found.set(key(formula), { line, ...(source !== undefined && { source }) })
    }
    return [...found.values()]
  }
}
