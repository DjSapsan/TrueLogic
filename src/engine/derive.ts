import { parts, type Formula, type Proof, type Request } from '../contract'
import { free, type Interner } from './intern'

interface Fact {
  formula: Formula
  rule: string
  from: Fact[]
  round: number
  /** Set on premises. */
  id?: string
}

const ROUNDS = 12
const FACTS = 300
const STEPS = 200

const NAMES = 8

/**
 * Bounded forward search with the familiar named rules, for proofs people can read. It misses many valid
 * arguments. Without a goal it looks for a contradiction.
 */
export function derive(
  premises: Request['premises'],
  goal: Formula | undefined,
  deadline: number,
  { make, not, instance, rename, fresh }: Interner,
  constants: string[] = [],
  /** A statement may be both true and false: a contradiction then proves nothing, nor does any rule that relies on that. */
  gluts = false,
  /** Intuitionistic: what is not false need not be true. */
  constructive = false,
): Proof | undefined {
  const imp = (a: Formula, b: Formula) => make({ op: 'imp', args: [a, b] })
  const both = (a: Formula, b: Formula) => make({ op: 'and', args: [a, b] })
  const facts = new Map<Formula, Fact>()
  const names = [...constants]
  let made = 0
  const introduce = () => {
    names.push(fresh(made++))
    return names.at(-1)!
  }
  // What holds of an arbitrary thing holds of all, so each of these is enough.
  const goals = goal ? [goal] : []
  for (let g = goal; g?.op === 'forall' && names.length < NAMES; ) goals.push((g = instance(g, introduce())))
  let round = 0
  let done: Fact | undefined

  const add = (rule: string, formula: Formula, ...from: Fact[]) => {
    if (done || facts.has(formula) || facts.size >= FACTS) return
    const fact: Fact = { formula, rule, from, round }
    facts.set(formula, fact)
    if (goal) {
      const reached = goals.indexOf(formula)
      if (reached < 0) return
      done = fact
      for (let i = reached - 1; i >= 0; i--) done = { formula: goals[i]!, rule: 'universal-generalization', from: [done], round }
      return
    }
    const other = facts.get(not(formula)) ?? (formula.op === 'not' ? facts.get(formula.args[0]) : undefined)
    if (formula.op === 'bottom') done = fact
    else if (other && !gluts) done = { formula: { op: 'bottom' }, rule: 'contradiction', from: [other, fact], round }
  }
  /** Only facts of earlier rounds count, which keeps proofs short. */
  const get = (f: Formula) => {
    const fact = facts.get(f)
    return fact && fact.round < round ? fact : undefined
  }
  const denial = (f: Formula) => get(not(f)) ?? (f.op === 'not' ? get(f.args[0]) : undefined)

  for (const { id, formula } of premises) {
    add('premise', formula)
    const fact = facts.get(formula)
    if (fact) fact.id ??= id
  }

  // Rules that build something new are used only for formulas that occur in the argument.
  const wanted = new Set<Formula>()
  const collect = (f: Formula) => {
    wanted.add(f)
    parts(f).forEach(collect)
  }
  premises.forEach((p) => collect(p.formula))
  goals.forEach(collect)

  const instantiate = (rule: string, x: Fact, name: string) => {
    if (x.formula.op !== 'forall' && x.formula.op !== 'exists') return
    const f = instance(x.formula, name)
    if (!facts.has(f)) collect(f)
    add(rule, f, x)
  }

  const use = (x: Fact, all: Fact[]) => {
    const f = x.formula
    if (f.op === 'and') f.args.forEach((a) => add('simplification', a, x))
    if (f.op === 'forall') {
      if (!names.length) introduce()
      for (const name of [...names]) instantiate('universal-instantiation', x, name)
    }
    if (f.op === 'exists' && names.length < NAMES && !names.some((name) => facts.has(instance(f, name))))
      instantiate('existential-instantiation', x, introduce())
    if (f.op === 'eq') {
      const [a, b] = f.args.map((t) => t.name) as [string, string]
      for (const y of all) {
        const g = y.formula.op === 'not' ? y.formula.args[0] : y.formula
        if (y === x || (g.op !== 'pred' && g.op !== 'eq')) continue
        add('identity', rename(y.formula, a, b), y, x)
        add('identity', rename(y.formula, b, a), y, x)
      }
    }
    if (f.op === 'iff') {
      add('biconditional-elimination', imp(f.args[0], f.args[1]), x)
      add('biconditional-elimination', imp(f.args[1], f.args[0]), x)
    }
    if (f.op === 'not') {
      const g = f.args[0]
      if (g.op === 'not' && !constructive) add('double-negation', g.args[0], x)
      if (g.op === 'or') add('de-morgan', both(not(g.args[0]), not(g.args[1])), x)
      if (g.op === 'and' && !constructive) add('de-morgan', make({ op: 'or', args: [not(g.args[0]), not(g.args[1])] }), x)
      if (g.op === 'imp' && !constructive) add('negated-conditional', both(g.args[0], not(g.args[1])), x)
      if (g.op === 'forall' || g.op === 'exists')
        add('quantifier-negation', make({ op: g.op === 'forall' ? 'exists' : 'forall', args: [g.args[0], not(g.args[1])] }), x)
    }
    if (f.op === 'imp' && !gluts) {
      const [a, b] = f.args
      const yes = get(a)
      if (yes) add('modus-ponens', b, x, yes)
      const no = denial(b)
      if (no) add('modus-tollens', not(a), x, no)
      for (const y of all) {
        const g = y.formula
        if (g.op === 'imp' && g.args[0] === b) add('hypothetical-syllogism', imp(a, g.args[1]), x, y)
      }
    }
    if (f.op === 'or' && !gluts) {
      const [a, b] = f.args
      const [notA, notB] = [denial(a), denial(b)]
      if (notA) add('disjunctive-syllogism', b, x, notA)
      if (notB) add('disjunctive-syllogism', a, x, notB)
      for (const y of all) {
        const g = y.formula
        const z = g.op === 'imp' && g.args[0] === a && get(imp(b, g.args[1]))
        if (g.op === 'imp' && z) add('dilemma', g.args[1], x, y, z)
      }
    }
  }
  const build = (f: Formula) => {
    if (f.op === 'top') add('always-true', f)
    if (f.op === 'not' && f.args[0].op === 'not') {
      const x = get(f.args[0].args[0])
      if (x) add('double-negation', f, x)
    }
    if (f.op === 'exists') {
      const cases = names.map((name) => instance(f, name))
      const x = cases.map(get).find(Boolean)
      cases.forEach(collect)
      if (x) add('existential-generalization', f, x)
    }
    if (f.op === 'eq') {
      const x = get(make({ op: 'eq', args: [f.args[1], f.args[0]] }))
      if (f.args[0].name === f.args[1].name) add('reflexivity', f)
      else if (x) add('identity', f, x)
    }
    if (f.op !== 'and' && f.op !== 'or' && f.op !== 'iff') return
    const [a, b] = f.op === 'iff' ? [get(imp(f.args[0], f.args[1])), get(imp(f.args[1], f.args[0]))] : f.args.map(get)
    if (f.op === 'or') {
      if (a || b) add('addition', f, (a ?? b)!)
    } else if (a && b) add(f.op === 'and' ? 'conjunction' : 'biconditional-introduction', f, a, b)
  }

  const late = () => performance.now() > deadline
  while (!done && round < ROUNDS && !late()) {
    const all = [...facts.values()]
    const aims = wanted.size
    round++
    for (const x of all) if (!late()) use(x, all)
    for (const f of [...wanted]) if (!late() && !free(f).length) build(f)
    if (facts.size === all.length && wanted.size === aims) break
  }
  if (!done) return

  let steps = 0
  const tree = (fact: Fact): Proof => ({
    rule: fact.rule,
    formulas: [fact.formula],
    from: fact.id === undefined ? [] : [fact.id],
    closed: false,
    children: ++steps > STEPS ? [] : fact.from.map(tree),
  })
  const proof = tree(done)
  return steps > STEPS ? undefined : proof
}
