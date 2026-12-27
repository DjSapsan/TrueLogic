import { fault, isFirstOrder, LIMITS, parts, symbolsIn, type Formula, type Term } from '../../contract'

/** An inference rule made by the user: letters stand for any formula. */
export interface OwnRule {
  name: string
  premises: Formula[]
  conclusion: Formula
}

/** How many lines each rule cites; a subproof counts as two, its assumption and the line it is used for. */
export const RULES = {
  premise: 0,
  assume: 0,
  'and-intro': 2,
  'and-elim': 1,
  'or-intro': 1,
  'or-elim': 5, // the disjunction, then a subproof for each part
  'imp-intro': 2, // a subproof
  'imp-elim': 2,
  'not-intro': 2, // a subproof
  'not-elim': 2,
  'iff-intro': 2,
  'iff-elim': 1,
  'top-intro': 0,
  'ex-falso': 1,
  'double-negation': 1,
  'modus-tollens': 2,
  'disjunctive-syllogism': 2,
  'forall-intro': 1,
  'forall-elim': 1,
  'exists-intro': 1,
  'exists-elim': 3, // the existential formula, then a subproof
  'eq-intro': 0,
  'eq-symmetry': 1,
  'eq-elim': 2,
  own: -1,
} as const
export type Rule = keyof typeof RULES

/** A line of a Fitch-style proof. An assumption opens a subproof; a lower depth, or another assumption at the same one, ends it. */
export interface Line {
  formula: Formula
  rule: Rule
  /** Places of the lines cited, counted from 0. */
  from: number[]
  depth: number
  /** With `own`: the rule as it was when used. */
  own?: OwnRule
}

export type Problem =
  | 'premise' // no longer a premise
  | 'source' // rests on a line that does not hold
  | 'scope' // cites a line of a subproof that has ended, or of none
  | 'arbitrary' // the name is not arbitrary
  | 'logic' // the logic does not have this rule
  | 'formula' // the formula cannot stand here
  | 'step' // the rule does not give this formula

export interface Checked {
  problem?: Problem
  /** Places of the assumptions of all subproofs around the line, its own included. */
  within: number[]
  /** Places of the premises and assumptions it depends on. */
  needs: number[]
}

export interface Terms {
  classical: boolean
  firstOrder: boolean
}

export const MAX_LINES = 300

export const key = (f: Formula) => JSON.stringify(f, ['op', 'name', 'args'])
export const same = (a: Formula, b: Formula) => key(a) === key(b)
export const not = (f: Formula): Formula => ({ op: 'not', args: [f] })
export const BOTTOM: Formula = { op: 'bottom' }

/** Within the limits. Does not recurse, so that hostile nesting is safe. */
export function fits(f: Formula): boolean {
  const todo: [Formula, number][] = [[f, 1]]
  for (let i = 0; i < todo.length; i++) {
    const [g, depth] = todo[i]!
    if (depth > LIMITS.depth || todo.length > LIMITS.nodes) return false
    for (const part of parts(g)) todo.push([part, depth + 1])
  }
  return true
}

/** What a quantified formula says of the thing with this name. */
export function instance(f: Formula, variable: string, name: string): Formula {
  if (f.op === 'pred' || f.op === 'eq')
    return { ...f, args: f.args.map((a): Term => (a.op === 'var' && a.name === variable ? { op: 'const', name } : a)) } as Formula
  if (f.op === 'forall' || f.op === 'exists')
    return f.args[0].name === variable ? f : { op: f.op, args: [f.args[0], instance(f.args[1], variable, name)] }
  return parts(f).length ? ({ op: f.op, args: parts(f).map((p) => instance(p, variable, name)) } as Formula) : f
}

export const constants = (formulas: Formula[]) => symbolsIn(formulas).flatMap((s) => (s.kind === 'const' ? s.symbol : []))

/** The name that the variable was exchanged for to get `f`, null if it does not occur, undefined if `f` is something else. */
function named(body: Formula, variable: string, f: Formula): string | null | undefined {
  if (same(body, f)) return null
  return constants([f]).find((name) => same(instance(body, variable, name), f))
}

/** Whether both are the same but for places where one has `a` and the other `b`. */
function exchanged(f: Formula, g: Formula, a: string, b: string): boolean {
  if (f.op !== g.op) return false
  const alike = (s: Term, t: Term) => (s.op === t.op && s.name === t.name) || (s.op === 'const' && t.op === 'const' && [s.name, t.name].sort().join() === [a, b].sort().join())
  if ((f.op === 'pred' && g.op === 'pred' && f.name === g.name && f.args.length === g.args.length) || (f.op === 'eq' && g.op === 'eq'))
    return f.args.every((s, i) => alike(s, g.args[i]!))
  if (f.op === 'pred' || f.op === 'eq') return false
  if ((f.op === 'forall' || f.op === 'exists') && f.args[0].name !== (g as typeof f).args[0].name) return false
  const [p, q] = [parts(f), parts(g)]
  return p.length ? p.every((x, i) => exchanged(x, q[i]!, a, b)) : same(f, g)
}

/** Reads the letters of a schema off a formula; false if it has another form. */
export function match(schema: Formula, f: Formula, letters: Map<string, Formula>): boolean {
  if (schema.op === 'atom') {
    const known = letters.get(schema.name)
    if (!known) letters.set(schema.name, f)
    return !known || same(known, f)
  }
  if (isFirstOrder(schema) || schema.op !== f.op) return false
  const inside = parts(f)
  return parts(schema).every((p, i) => match(p, inside[i]!, letters))
}

/** Subproofs around a line at this depth that comes after the given lines. */
export const around = (checked: Checked[], depth: number) => (checked.at(-1)?.within ?? []).slice(0, depth)
const starts = (whole: number[], start: number[]) => start.every((n, i) => whole[i] === n)

/** Checks one more line, given that the lines before were checked. */
export function checkLine(line: Line, lines: Line[], checked: Checked[], premises: Formula[], { classical, firstOrder }: Terms): Checked {
  const at = checked.length
  const { formula: f, rule, from, depth } = line
  const before = checked.at(-1)?.within ?? []
  const level = Math.max(0, Math.min(Number.isInteger(depth) ? depth : 0, before.length + (rule === 'assume' ? 1 : 0)))
  const within = rule === 'assume' ? [...before.slice(0, Math.max(0, level - 1)), at] : before.slice(0, level)
  const fail = (problem: Problem): Checked => ({ problem, within, needs: [] })
  const ok = (needs: number[]): Checked => ({ within, needs: [...new Set(needs)].sort((a, b) => a - b) })

  if (level !== depth || at >= MAX_LINES || !Object.hasOwn(RULES, rule) || (rule === 'assume' && !depth)) return fail('step')
  if (!fits(f)) return fail('formula')
  if (!firstOrder && [f].concat(allParts(f)).some(isFirstOrder)) return fail('formula')
  if (fault([...premises, ...lines.slice(0, at).filter((_, i) => !checked[i]!.problem).map((l) => l.formula), f])) return fail('formula')
  if (rule === 'premise') return depth ? fail('step') : premises.some((p) => same(p, f)) ? ok([at]) : fail('premise')
  if (rule === 'assume') return from.length ? fail('step') : ok([at])

  const size = rule === 'own' ? line.own?.premises.length : RULES[rule]
  if (from.length !== size || from.some((n) => !Number.isInteger(n) || n < 0 || n >= at)) return fail('step')
  /** Where the cited lines begin that make up subproofs. */
  const subproofs = { 'imp-intro': 0, 'not-intro': 0, 'or-elim': 1, 'exists-elim': 1 }[rule as string] ?? from.length
  const needs: number[] = []
  for (const n of from.slice(0, subproofs)) {
    if (!starts(within, checked[n]!.within)) return fail('scope')
    needs.push(...checked[n]!.needs)
  }
  for (let i = subproofs; i < from.length; i += 2) {
    const [start, end] = [from[i]!, from[i + 1]!]
    const inside = checked[start]!.within
    if (lines[start]!.rule !== 'assume' || within.includes(start) || !starts(within, inside.slice(0, -1))) return fail('scope')
    // also a line from around the subproof, which others repeat in it
    if (!starts(inside, checked[end]!.within)) return fail('scope')
    needs.push(...checked[end]!.needs.filter((n) => n !== start))
  }
  if (from.some((n) => checked[n]!.problem)) return fail('source')

  const cited = from.map((n) => lines[n]!.formula)
  const [a, b, c, d, e] = cited as [Formula, Formula, Formula, Formula, Formula]
  const gives = (...results: Formula[]) => (results.some((r) => same(r, f)) ? ok(needs) : fail('step'))
  /** Whether the name says nothing of a particular thing. */
  const arbitrary = (name: string, others: Formula[], assumed: number[]) =>
    !constants([...others, ...assumed.map((n) => lines[n]!.formula)]).includes(name)

  switch (rule) {
    case 'and-intro':
      return gives({ op: 'and', args: [a, b] })
    case 'and-elim':
      return a.op === 'and' ? gives(...a.args) : fail('step')
    case 'or-intro':
      return f.op === 'or' && f.args.some((g) => same(g, a)) ? ok(needs) : fail('step')
    case 'or-elim':
      return a.op === 'or' && same(a.args[0], b) && same(a.args[1], d) && same(c, e) ? gives(c) : fail('step')
    case 'imp-intro':
      return gives({ op: 'imp', args: [a, b] })
    case 'imp-elim':
      return a.op === 'imp' && same(a.args[0], b) ? gives(a.args[1]) : fail('step')
    case 'not-intro':
      return b.op === 'bottom' ? gives(not(a)) : fail('step')
    case 'not-elim':
      return same(b, not(a)) ? gives(BOTTOM) : fail('step')
    case 'iff-intro':
      return a.op === 'imp' && same(b, { op: 'imp', args: [a.args[1], a.args[0]] }) ? gives({ op: 'iff', args: a.args }) : fail('step')
    case 'iff-elim':
      return a.op === 'iff' ? gives({ op: 'imp', args: a.args }, { op: 'imp', args: [a.args[1], a.args[0]] }) : fail('step')
    case 'top-intro':
      return gives({ op: 'top' })
    case 'ex-falso':
      return a.op === 'bottom' ? ok(needs) : fail('step')
    case 'double-negation':
      if (!classical) return fail('logic')
      return a.op === 'not' && a.args[0].op === 'not' ? gives(a.args[0].args[0]) : fail('step')
    case 'modus-tollens':
      return a.op === 'imp' && same(b, not(a.args[1])) ? gives(not(a.args[0])) : fail('step')
    case 'disjunctive-syllogism':
      if (a.op !== 'or') return fail('step')
      return gives(...(same(b, not(a.args[0])) ? [a.args[1]] : []), ...(same(b, not(a.args[1])) ? [a.args[0]] : []))
    case 'forall-elim':
      return a.op === 'forall' && named(a.args[1], a.args[0].name, f) !== undefined ? ok(needs) : fail('step')
    case 'exists-intro':
      return f.op === 'exists' && named(f.args[1], f.args[0].name, a) !== undefined ? ok(needs) : fail('step')
    case 'forall-intro': {
      const name = f.op === 'forall' ? named(f.args[1], f.args[0].name, a) : undefined
      if (name === undefined) return fail('step')
      return name === null || arbitrary(name, [f], needs) ? ok(needs) : fail('arbitrary')
    }
    case 'exists-elim': {
      const name = a.op === 'exists' && same(c, f) ? named(a.args[1], a.args[0].name, b) : undefined
      if (name === undefined) return fail('step')
      return name === null || arbitrary(name, [a, f], checked[from[2]!]!.needs.filter((n) => n !== from[1])) ? ok(needs) : fail('arbitrary')
    }
    case 'eq-intro':
      return f.op === 'eq' && f.args[0].name === f.args[1].name ? ok(needs) : fail('step')
    case 'eq-symmetry':
      return a.op === 'eq' ? gives({ op: 'eq', args: [a.args[1], a.args[0]] }) : fail('step')
    case 'eq-elim':
      return a.op === 'eq' && exchanged(b, f, a.args[0].name, a.args[1].name) ? ok(needs) : fail('step')
    case 'own': {
      const { premises: schemas, conclusion } = line.own!
      const letters = new Map<string, Formula>()
      if (![...schemas, conclusion].every(fits)) return fail('step')
      return schemas.every((s, i) => match(s, cited[i]!, letters)) && match(conclusion, f, letters) ? ok(needs) : fail('step')
    }
  }
}

const allParts = (f: Formula): Formula[] => parts(f).flatMap((p) => [p, ...allParts(p)])

export function check(lines: Line[], premises: Formula[], terms: Terms): Checked[] {
  const checked: Checked[] = []
  for (const line of lines) checked.push(checkLine(line, lines, checked, premises, terms))
  return checked
}

/** The own rules a proof of the goal rests on; null while there is none. The proof with the fewest is taken. */
export function proven(lines: Line[], checked: Checked[], goal: Formula | null, sure: (rule: OwnRule) => boolean): OwnRule[] | null {
  const rests = (at: number, seen = new Set<number>()): OwnRule[] => {
    if (seen.has(at)) return []
    seen.add(at)
    const { own, from } = lines[at]!
    return [...(own && !sure(own) ? [own] : []), ...from.flatMap((n) => rests(n, seen))]
  }
  const all = lines.flatMap((l, i) => (goal && !checked[i]!.problem && !checked[i]!.within.length && same(l.formula, goal) ? [rests(i)] : []))
  const [best] = all.sort((a, b) => a.length - b.length)
  return best ? [...new Map(best.map((r) => [JSON.stringify(r), r])).values()] : null
}
