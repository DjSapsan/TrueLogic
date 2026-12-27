import { parts, type Formula, type PanelProps, type Response, type Solve, type Term, type TruthValue } from '../../contract'

type Premises = PanelProps['premises']

/**
 * What the premises make of a statement: true in all cases they allow, in none, or in some. Where statements may be
 * both true and false: `refuted`, false in all cases but perhaps also true, or `both`.
 */
export type Value = 'forced' | 'impossible' | 'possible' | 'unknown' | 'refuted' | 'both'

/** The formula follows once `given` is added; `from`: ids of the premises it needs. */
export interface Consequence {
  given: Formula[]
  formula: Formula
  from: string[]
}

/** Each of `by` would make the formula follow. It is a premise with this id, or the conclusion. */
export interface Explained {
  formula: Formula
  id?: string
  by: Formula[][]
}

export interface Findings {
  conflict?: boolean
  /** By key. */
  values?: Record<string, Value>
  consequences?: Consequence[]
  explained?: Explained[]
  /** Something could not be settled. */
  partial?: boolean
}

export interface Question {
  logic: string
  premises: Premises
  conclusion: Formula | null
  facts: Formula[]
}

export const key = (f: Formula) => JSON.stringify(f, ['op', 'name', 'args'])
export const opposite = (f: Formula): Formula => (f.op === 'not' ? f.args[0] : { op: 'not', args: [f] })
const imp = (a: Formula, b: Formula): Formula => ({ op: 'imp', args: [a, b] })
const and = (a: Formula, b: Formula): Formula => ({ op: 'and', args: [a, b] })
const x: Term = { op: 'var', name: 'x' }
const all = (body: Formula): Formula => ({ op: 'forall', args: [x, body] })
const some = (body: Formula): Formula => ({ op: 'exists', args: [x, body] })

const inside = (f: Formula): Formula[] => [f, ...parts(f).flatMap(inside)]
const tuples = <T>(items: T[], length: number): T[][] =>
  length ? tuples(items, length - 1).flatMap((rest) => items.map((item) => [...rest, item])) : [[]]

/** Predicates are said of all constants unless that gives more statements. */
const MANY = 40
/** Up to so many statements, pairs of them are tried as explanations. */
const PAIRED = 16

/** Statements about particular things: those that occur, and what else the predicates may say of the constants. */
export function statements(symbols: PanelProps['symbols'], formulas: Formula[]): Formula[] {
  const things = symbols.filter((s) => s.kind === 'const').map((s): Term => ({ op: 'const', name: s.symbol }))
  const predicates = symbols.filter((s) => s.kind === 'pred')
  const few = predicates.reduce((sum, { places }) => sum + things.length ** places, 0) <= MANY
  return [
    ...new Map(
      [
        ...symbols.filter((s) => s.kind === 'atom').map((s): Formula => ({ op: 'atom', name: s.symbol })),
        ...(few ? predicates.flatMap((p) => tuples(things, p.places).map((args): Formula => ({ op: 'pred', name: p.symbol, args }))) : []),
        ...formulas.flatMap(inside).filter((f) => f.op === 'pred' && f.args.every((a) => a.op === 'const')),
      ].map((f) => [key(f), f]),
    ).values(),
  ]
}

const NOTHING: NonNullable<Response['structure']> = { domain: ['d1'], constants: {}, predicates: {} }

/** Whether a formula is true in a countermodel; what the countermodel leaves open is taken as false. */
const holds = (f: Formula, model: Response) => (model.worlds ? trueAt(f, model.worlds) : [true, 'both'].includes(valueOf(f, model)))
/** The same at a world; in intuitionistic logic → and ¬ speak of every world seen from there. */
function trueAt(f: Formula, model: NonNullable<Response['worlds']>, at = 0): boolean {
  const seen = model.access.flatMap(([from, to]) => (from === at ? to! : []))
  const [a, b] = parts(f).map((g) => (world: number) => trueAt(g, model, world)) as [(world: number) => boolean, (world: number) => boolean]
  const reach = model.frame === 'intuitionistic' ? seen : [at]
  switch (f.op) {
    case 'atom':
      return model.facts[at]!.includes(f.name)
    case 'top':
      return true
    case 'and':
      return a(at) && b(at)
    case 'or':
      return a(at) || b(at)
    case 'not':
      return !reach.some(a)
    case 'imp':
      return reach.every((world) => !a(world) || b(world))
    case 'iff':
      return reach.every((world) => a(world) === b(world))
    case 'box':
      return seen.every(a)
    case 'diamond':
      return seen.some(a)
    default:
      return false
  }
}
const rank = (value: TruthValue) => (value === true ? 2 : value ? 1 : 0)
const least = (a: TruthValue, b: TruthValue) => (rank(a) < rank(b) ? a : b)
const most = (a: TruthValue, b: TruthValue) => (rank(a) < rank(b) ? b : a)
function valueOf(f: Formula, model: Response, at: Record<string, string> = {}): TruthValue {
  const { domain, constants, predicates, middle } = model.structure ?? NOTHING
  const thing = (term: Term) => at[term.name] ?? constants[term.name] ?? domain[0]
  const is = (g: Formula) => valueOf(g, model, at)
  const no = (value: TruthValue) => (typeof value === 'string' ? value : !value)
  switch (f.op) {
    case 'atom':
      return model.countermodel?.[f.name] ?? false
    case 'top':
      return true
    case 'bottom':
    case 'box':
    case 'diamond':
      return false
    case 'pred': {
      const among = (tuples: string[][] = []) => tuples.some((things) => f.args.every((a, i) => thing(a) === things[i]))
      return among(predicates[f.name]) || (!!middle && among(middle.predicates[f.name]) && middle.value)
    }
    case 'eq':
      return thing(f.args[0]) === thing(f.args[1])
    case 'forall':
      return domain.map((d) => valueOf(f.args[1], model, { ...at, [f.args[0].name]: d })).reduce(least, true)
    case 'exists':
      return domain.map((d) => valueOf(f.args[1], model, { ...at, [f.args[0].name]: d })).reduce(most, false)
    case 'not':
      return no(is(f.args[0]))
    case 'and':
      return least(is(f.args[0]), is(f.args[1]))
    case 'or':
      return most(is(f.args[0]), is(f.args[1]))
    case 'imp':
      return most(no(is(f.args[0])), is(f.args[1]))
    case 'iff': {
      const [a, b] = f.args.map(is) as [TruthValue, TruthValue]
      return least(most(no(a), b), most(no(b), a))
    }
  }
}

/** Ids of the premises needed, `clash` if they contradict each other, null if it does not follow, undefined if unsettled. */
type Answer = string[] | 'clash' | null | undefined

/** Asks what follows from some premises. A countermodel answers many later questions, so it is kept. */
export function asker(premises: { id: string; formula: Formula }[], logic: string, solve: Solve, until = Infinity) {
  const cases: Response[] = []
  const ask = async (conclusion: Formula, given: Formula[] = []): Promise<Answer> => {
    if (cases.some((c) => given.every((f) => holds(f, c)) && !holds(conclusion, c))) return null
    if (performance.now() < until) {
      const claims = [...premises, ...given.map((formula, i) => ({ id: `+${i}`, formula }))]
      const response = await solve({ v: 1, id: 'explore', logic, premises: claims.map(({ id, formula }) => ({ id, formula })), conclusion })
      const { status, warnings, needless } = response
      if (status === 'invalid') {
        cases.push(response)
        return null
      }
      if (warnings.includes('inconsistent-premises')) return 'clash'
      if (warnings.includes('tautological-conclusion')) return []
      if (status === 'valid' && !(given.length && warnings.includes('consistency-unknown')))
        return claims.map((p) => p.id).filter((id) => !needless?.includes(id))
    }
    ask.partial = true
  }
  ask.partial = false
  return ask
}
type Ask = ReturnType<typeof asker>

/** “If a, then b” or “all a are b”, taken apart; `put` says something else as widely. */
function conditional(f: Formula) {
  const inner = f.op === 'forall' ? f.args[1] : f
  if (inner.op !== 'imp') return null
  const [a, b] = inner.args
  return { a, b, put: (body: Formula): Formula => (f.op === 'forall' ? { op: 'forall', args: [f.args[0], body] } : body) }
}

/** Smallest sets of hypotheses that agree with the premises and entail the target with their help, not alone. */
async function explanations(ask: Ask, target: Formula, facts: Formula[], others: Formula[] = []): Promise<Formula[][]> {
  const rule = conditional(target)
  // it must not work by ruling out the condition
  const idle = rule && rule.put(opposite(rule.a))
  const rest: Formula[] = []
  const attempt = async (given: Formula[]) => {
    const needed = await ask(target, given)
    if (needed === null && given.length === 1) rest.push(...given)
    if (!Array.isArray(needed) || needed.every((id) => id.startsWith('+'))) return []
    return idle && Array.isArray(await ask(idle, given)) ? [] : [given]
  }
  const found: Formula[][] = []
  for (const h of [...facts, ...facts.map(opposite)]) if (key(h) !== key(target)) found.push(...(await attempt([h])))
  if (facts.length <= PAIRED)
    for (const [i, a] of rest.entries())
      for (const b of rest.slice(i + 1)) if (key(b) !== key(opposite(a))) found.push(...(await attempt([a, b])))
  for (const h of others) if (key(h) !== key(target)) found.push(...(await attempt([h])))
  return found
}

/** “All A are B”, “no A are B”, “some A are B”… for the one-place predicates in some formulas, the stronger ones first. */
function generalities(formulas: Formula[]) {
  const names = formulas.flatMap(inside).flatMap((f) => (f.op === 'pred' && f.args.length === 1 ? f.name : []))
  const kinds = [...new Set(names)].sort().map((name): Formula => ({ op: 'pred', name, args: [x] }))
  const pairs = kinds.flatMap((a) => kinds.filter((b) => b !== a).map((b) => [a, b] as const))
  const once = pairs.filter(([a, b]) => kinds.indexOf(a) < kinds.indexOf(b))
  const links = [...pairs.map(([a, b]) => all(imp(a, b))), ...once.map(([a, b]) => all(imp(a, opposite(b))))]
  const shared = once.map(([a, b]) => some(and(a, b)))
  return {
    hypotheses: [...links, ...shared, ...kinds.map(some)],
    all: [
      ...kinds.flatMap((a) => [all(a), all(opposite(a))]),
      ...links,
      ...shared,
      ...pairs.map(([a, b]) => some(and(a, opposite(b)))),
      ...kinds.flatMap((a) => [some(a), some(opposite(a))]),
    ],
  }
}

/** Finds in turn what the premises settle, what else follows, and what might explain them; tells after each turn. */
export async function explore({ logic, premises, conclusion, facts }: Question, solve: Solve, tell: (found: Findings) => void, ms = 4000) {
  const until = performance.now() + ms
  const ask = asker(premises, logic, solve, until)
  const found: Findings = {}
  const report = (more: Findings) => tell({ ...Object.assign(found, more), partial: found.partial || ask.partial })
  if ((await ask({ op: 'bottom' })) === 'clash') return report({ conflict: true })

  const said = new Set(premises.map((p) => key(p.formula)))
  const values: Record<string, Value> = {}
  const news: Consequence[] = []
  for (const fact of facts) {
    const yes = await ask(fact)
    const no = await ask(opposite(fact))
    if (yes === 'clash' || no === 'clash') return report({ conflict: true })
    const refuted = no && !yes && (await ask({ op: 'bottom' }, [fact])) === null
    values[key(fact)] = yes && no ? 'both' : yes ? 'forced' : no ? (refuted ? 'refuted' : 'impossible') : yes === null && no === null ? 'possible' : 'unknown'
    for (const [formula, from] of [[fact, yes], [opposite(fact), no]] as const)
      if (from && !said.has(key(formula))) news.push({ given: [], formula, from })
  }
  report({ values })

  const literals = new Set(facts.flatMap((f) => [key(f), key(opposite(f))]))
  const given = premises.filter((p) => literals.has(key(p.formula)))
  const general = generalities([...premises.map((p) => p.formula), ...(conclusion ? [conclusion] : [])])
  for (const formula of general.all) {
    const from = said.has(key(formula)) ? null : await ask(formula)
    // no news: what one premise says already, or what particular statements and earlier findings show
    if (!Array.isArray(from) || from.length < 2) continue
    const known = [...given, ...news].map(({ formula }, i) => ({ id: `${i}`, formula }))
    if (!Array.isArray(await asker(known, logic, solve, until)(formula))) news.push({ given: [], formula, from })
  }

  /** `a ∴ b`, or the same the other way round if a premise says just that. */
  const links = new Map<string, Consequence>()
  const link = async (a: Formula, b: Formula) => {
    const denied = (pair: Formula[]) => pair.filter((f) => f.op === 'not').length
    const forms = [[a, b], [opposite(b), opposite(a)]] as [Formula, Formula][]
    // not in every logic does one of them hold if the other does
    for (const best of forms.filter(([p, q]) => !said.has(key(imp(p, q)))).sort((p, q) => denied(p) - denied(q))) {
      if (Array.isArray(await ask(best[0]))) return
      const from = await ask(best[1], [best[0]])
      if (!Array.isArray(from) || !from.includes('+0')) continue
      links.set(best.map(key).join(), { given: [best[0]], formula: best[1], from: from.slice(0, -1) })
      return
    }
  }
  const open = facts.filter((f) => values[key(f)] === 'possible')
  for (const [i, a] of open.entries())
    for (const b of open.slice(i + 1)) for (const p of [a, opposite(a)]) for (const q of [b, opposite(b)]) await link(p, q)
  for (const { id, formula } of premises) {
    const rule = conditional(formula)
    if (!rule) continue
    if (formula.op === 'imp') await link(rule.a, rule.b)
    const turned = rule.put(imp(opposite(rule.b), opposite(rule.a)))
    if (formula.op === 'forall' && ![...said, ...news.map((n) => key(n.formula))].includes(key(turned))) links.set(key(turned), { given: [], formula: turned, from: [id] })
  }
  report({ consequences: [...news, ...[...links.values()].sort((a, b) => b.from.length - a.from.length)] })

  const explained: Explained[] = []
  for (const { id, formula, axiom } of given) {
    if (axiom || explained.some((e) => key(e.formula) === key(formula))) continue
    const others = asker(premises.filter((p) => key(p.formula) !== key(formula)), logic, solve, until)
    const by = (await others(formula)) === null ? await explanations(others, formula, facts) : []
    if (by.length) explained.push({ formula, id, by })
    found.partial ||= others.partial
  }
  if (conclusion && (await ask(conclusion)) === null) {
    const goal = conclusion.op === 'imp' ? conclusion.args[1] : conclusion
    const bridges = facts.filter((f) => f.op === 'atom').map((f) => imp(values[key(f)] === 'impossible' ? opposite(f) : f, goal))
    const by = await explanations(ask, conclusion, open, [...(literals.has(key(goal)) ? bridges : []), ...general.hypotheses])
    if (by.length) explained.push({ formula: conclusion, by })
  }
  report({ explained })
}
