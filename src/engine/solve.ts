import {
  fault,
  isFirstOrder,
  isModal,
  LIMITS,
  parts,
  type Formula,
  type LimitCode,
  type Proof,
  type Request,
  type Response,
  type TruthValue,
} from '../contract'
import { derive } from './derive'
import { fallacies } from './fallacies'
import { free, interner, type Interner } from './intern'
import { solveByWorlds } from './kripke'
import { logics } from './logics'
import { enough, evaluator, findWorld, threeValuedEvaluator, translator, wander, type World } from './models'
import { threeValuedTable, truthTable } from './table'
import { classical, refutation, search, threeValued, valuation, type Calculus, type Signed } from './tableau'
import { venn } from './venn'

type Premises = Request['premises']

/** Every subformula, parents before children; undefined if there are more than `max`. */
function flatten(roots: Formula[], max: number): Formula[] | undefined {
  const nodes = [...roots]
  for (let i = 0; i < nodes.length && nodes.length <= max; i++) nodes.push(...parts(nodes[i]!))
  return nodes.length > max ? undefined : nodes
}

/** The values of all parts in a world; of a quantified formula, those of its instances that matter. */
function explain(value: (f: Formula) => TruthValue, premises: Premises, conclusion: Formula, instances: (f: Formula) => Formula[]): Proof {
  let steps = 0
  const show = (nested: boolean, f: Formula, id?: string): Proof => {
    const truth = value(f)
    let below: Formula[] = []
    if (nested && ++steps <= LIMITS.steps) {
      below = f.op === 'forall' || f.op === 'exists' ? instances(f) : parts(f)
      // One counterexample or one witness is enough.
      const decisive = (f.op === 'forall' && truth !== true) || (f.op === 'exists' && truth !== false) ? below.find((g) => value(g) === truth) : undefined
      if (decisive) below = [decisive]
    }
    return {
      rule: `${truth}`,
      formulas: [f],
      from: id === undefined ? [] : [id],
      closed: false,
      children: below.map((g) => show(nested, g)),
    }
  }
  const all = (nested: boolean) => [...premises.map((p) => show(nested, p.formula, p.id)), show(nested, conclusion)]
  const children = all(true)
  return { rule: 'countermodel', formulas: [], from: [], closed: false, children: steps > LIMITS.steps ? all(false) : children }
}

/** How long the tableau may still take when the truth table has already decided. */
const SECOND_OPINION = 200
/** The first turn of each method when neither is sure to end. */
const TURN = 25

const assume = (truths: Formula[], falsity?: Formula): Signed[] => [
  ...truths.map((f): Signed => [f, true]),
  ...(falsity ? [[falsity, false] as Signed] : []),
]

/** What the search for worlds and the one for proofs need to know of a logic. */
interface Ways {
  /** Says classically that `truths` are true and `falsity` is not. */
  claims(truths: Formula[], falsity?: Formula): Formula[]
  calculus: Calculus
  /** A statement may be both true and false. */
  gluts?: boolean
}

/** Looks for a world and for a proof by turns, with ever more things and names; if neither comes soon, also tries a derivation. */
function decide(truths: Formula[], falsity: Formula | undefined, ways: Ways, constants: string[], tools: Interner, deadline: number): World | 'closed' | 'timeout' {
  const signed = assume(truths, falsity)
  const claims = ways.claims(truths, falsity)
  const { calculus } = ways
  const bound = enough(claims, constants)
  let [size, extra] = [1, 0]
  let [patience, effort] = [TURN, TURN]
  let soon = performance.now() + 4 * TURN
  while (performance.now() < deadline && (size || extra >= 0)) {
    if (size) {
      const world = findWorld(claims, constants, size, Math.min(deadline, performance.now() + patience), deadline)
      if (world === 'timeout') patience *= 2
      else if (world === 'large') size = 0
      else if (world) return world
      else if (size === bound) return 'closed'
      else if (++size > Math.max(LIMITS.things, bound ?? 0)) size = 0
    }
    if (extra >= 0) {
      const found = search(signed, Math.min(deadline, performance.now() + effort), tools, constants, extra, calculus)
      if (found === 'closed') return found
      if (found === 'timeout') effort *= 2
      else if (found === 'short') extra++
      else extra = -1
    }
    const now = performance.now()
    if (now > soon) {
      soon = Infinity
      const premises = truths.map((formula) => ({ id: '', formula }))
      if (derive(premises, falsity, Math.min(deadline, now + 2 * TURN), tools, constants, ways.gluts)) return 'closed'
    }
  }
  return 'timeout'
}

export function solve(request: Request, limits = LIMITS): Response {
  const start = performance.now()
  const deadline = start + limits.ms
  const answer = (rest: Partial<Response>): Response => ({ v: 1, id: request.id, status: 'unknown', warnings: [], ...rest })
  const over = (code: LimitCode) => answer({ warnings: [code] })
  const broken = () => answer({ status: 'error', error: 'internal' })

  const logic = logics.find((l) => l.id === request.logic)
  if (!logic) return answer({ status: 'error', error: 'unknown-logic' })
  const nodes = flatten([...request.premises.map((p) => p.formula), request.conclusion], limits.nodes)
  if (!nodes) return over('limit-nodes')
  const quantified = nodes.some(isFirstOrder)
  if (quantified && (!logic.firstOrder || fault([...request.premises.map((p) => p.formula), request.conclusion])))
    return answer({ status: 'error', error: 'bad-request' })
  if (nodes.some(isModal) && !logic.connectives.some((c) => c.op === 'box')) return answer({ status: 'error', error: 'bad-request' })
  const sorted = (names: string[]) => [...new Set(names)].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
  const atoms = sorted(nodes.flatMap((f) => (f.op === 'atom' ? f.name : [])))
  if (atoms.length > limits.atoms) return over('limit-atoms')

  const tools = interner()
  const { shared, distinct } = tools.share(nodes)
  const terms = distinct.flatMap((f) => (f.op === 'pred' || f.op === 'eq' ? f.args : []))
  const constants = sorted(terms.flatMap((t) => (t.op === 'const' ? t.name : [])))
  const conclusion = shared.get(request.conclusion)!
  const premises = request.premises.map((p) => ({ id: p.id, formula: shared.get(p.formula)! }))
  if (logic.frame) return answer(solveByWorlds({ frame: logic.frame, premises, conclusion, tools, deadline }))
  const { middle } = logic
  const table =
    quantified || atoms.length > (middle ? limits.exact3 : limits.exact)
      ? undefined
      : middle
        ? threeValuedTable(distinct, atoms, middle)
        : truthTable(distinct, atoms)
  const plain: Ways = {
    claims: (truths, falsity) => (falsity ? [...truths, tools.not(falsity)] : truths),
    calculus: classical,
  }
  const translate = middle && translator(tools, middle)
  const ways: Ways = translate
    ? {
        claims: (truths, falsity) => [...truths.map((f) => translate(f)), ...(falsity ? [tools.not(translate(falsity))] : [])],
        calculus: threeValued(tools, { gaps: middle === 'neither', gluts: middle === 'both' }),
        gluts: middle === 'both',
      }
    : plain
  const { calculus } = ways

  const formulas = (list: Premises) => list.map((p) => p.formula)
  /** A primed fact says that something has at least the third value. */
  const known = (values: TruthValue[]): World => ({
    size: 1,
    constants: {},
    facts: new Set(atoms.flatMap((name, i) => (values[i] === true ? name : values[i] ? `${name}'` : []))),
  })
  /** Without quantifiers: a case where `truths` are true and `falsity` is not, null if there is none. */
  const find = (truths: Formula[], falsity: Formula | undefined, until: number, rows = table, { claims } = ways): World | null | undefined => {
    if (rows) {
      const row = rows.find(truths, falsity, until)
      return typeof row === 'number' ? known(atoms.map((_, i) => rows.value(row, i))) : row
    }
    const found = findWorld(claims(truths, falsity), [], 1, until)
    return typeof found === 'string' ? undefined : found
  }
  /** Whether the conclusion follows; without one, whether the premises clash. */
  const follows = (truths: Formula[], falsity?: Formula): boolean | undefined => {
    const now = performance.now()
    const until = table ? deadline : now + (deadline - now) / 4
    const found = quantified ? decide(truths, falsity, ways, constants, tools, until) : find(truths, falsity, until)
    return found === 'timeout' || found === undefined ? undefined : found === 'closed' || found === null
  }
  /** Leaves out every premise that is not needed for that. */
  const reduce = (falsity?: Formula) =>
    premises.reduce((kept, p) => {
      const rest = kept.filter((o) => o !== p)
      return follows(formulas(rest), falsity) ? rest : kept
    }, premises)

  const atom = (name: string) => tools.make({ op: 'atom', name })
  let world: World | undefined
  let classically = false
  let lucky = false
  const by = (part: number) => start + limits.ms * part
  let settled = true
  // A classical countermodel counts in every logic with a third value, and is easier to grasp.
  if (quantified) {
    const plainly = middle && decide(formulas(premises), conclusion, plain, constants, tools, by(0.25))
    classically = plainly === 'closed'
    const found = typeof plainly === 'object' ? plainly : decide(formulas(premises), conclusion, ways, constants, tools, by(0.6))
    if (found === 'timeout') settled = false
    else if (found !== 'closed') world = found
  } else {
    const sure = find(formulas(premises), conclusion, by(0.4))
    const now = performance.now()
    const patience = sure === undefined ? by(0.6) : Math.min(deadline, now + SECOND_OPINION)
    const assumed = assume(formulas(premises), conclusion)
    const plainly = middle && find(formulas(premises), conclusion, now + (patience - now) / 2, atoms.length > limits.exact ? undefined : truthTable(distinct, atoms), plain)
    classically = plainly === null
    const found = plainly ? [] : search(assumed, patience, tools, [], 0, calculus)
    if (sure !== undefined && found !== 'timeout' && (found === 'closed') !== (sure === null)) return broken()
    if (typeof found !== 'string') world = plainly || known(valuation(found, atoms.map(atom), tools.not))
    else if (sure) world = sure
    else if (found === 'timeout' && sure === undefined) settled = false
  }
  if (!settled) {
    world = wander(ways.claims(formulas(premises), conclusion), constants, quantified, by(0.8))
    if (!world) return over('limit-time')
    lucky = true
  }

  const columns = [...atoms.map(atom), ...formulas(premises), conclusion]
  const extras = (): Partial<Response> => {
    if (quantified) {
      if (middle) return {}
      const diagram = venn(formulas(premises), distinct, constants, atoms, performance.now() + SECOND_OPINION)
      return diagram ? { venn: diagram } : {}
    }
    return table && atoms.length <= (middle ? limits.table3 : limits.table)
      ? { table: { heads: columns, columns: columns.map((f) => table.column(f)) } }
      : {}
  }

  if (world) {
    const { size, facts } = world
    const domain: string[] = []
    for (let i = 1; domain.length < size; i++) if (!tools.used.has(`d${i}`)) domain.push(`d${i}`)
    const things = Object.fromEntries(domain.map((name, i) => [name, i]))
    const named = { size, facts, constants: { ...world.constants, ...things } }
    const value = middle ? threeValuedEvaluator(named, middle) : evaluator(named)
    const holds = (f: Formula) => value(f) === true || value(f) === 'both'
    if (holds(conclusion) || !premises.every((p) => holds(p.formula))) return broken()

    const instances = (f: Formula, names: string[]) =>
      f.op === 'forall' || f.op === 'exists' ? names.map((name) => tools.instance(f, name)) : []
    // Reading “all A are B” as also saying that there are A.
    const imports = formulas(premises).flatMap((f) =>
      f.op === 'forall' && f.args[1].op === 'imp' && free(f.args[1].args[0]).includes(f.args[0].name) ? [tools.make({ op: 'exists', args: [f.args[0], f.args[1].args[0]] })] : [],
    )
    const traditional = [...formulas(premises), ...imports]
    const predicates = sorted(distinct.flatMap((f) => (f.op === 'pred' ? f.name : [])))
    /** What each predicate is true of, or has the third value of. */
    const extension = (third: boolean) =>
      Object.fromEntries(
        predicates.map((name) => [
          name,
          [...facts].flatMap((fact) => {
            const [head, ...rest] = fact.split(' ')
            if (head !== (third ? `${name}'` : name) || (third && facts.has([name, ...rest].join(' ')))) return []
            return [rest.map((i) => domain[Number(i)]!)]
          }).sort(),
        ]),
      )
    return answer({
      status: 'invalid',
      countermodel: Object.fromEntries(atoms.map((name) => [name, value(atom(name))])),
      ...(quantified && {
        structure: {
          domain,
          constants: Object.fromEntries(constants.map((c) => [c, domain[world.constants[c]!]!])),
          predicates: extension(false),
          ...(middle && { middle: { value: middle, predicates: extension(true) } }),
        },
      }),
      warnings: [
        ...(lucky ? (['random-search'] as const) : []),
        ...(classically ? (['classically-valid'] as const) : []),
        ...(imports.length && follows(traditional, conclusion) && follows(traditional) === false ? (['existential-import'] as const) : []),
        ...fallacies(formulas(premises).flatMap((f) => [f, ...(f.op === 'forall' ? instances(f, constants) : [])]), conclusion),
      ],
      proof: explain(value, premises, conclusion, (f) => instances(f, domain)),
      ...extras(),
    })
  }

  const prove = (truths: Premises, goal?: Formula): Proof => {
    const until = Math.max(deadline, performance.now() + SECOND_OPINION)
    return (
      derive(truths, goal, quantified ? Math.min(until, performance.now() + SECOND_OPINION) : deadline, tools, constants, middle === 'both') ??
      refutation(assume(formulas(truths), goal), until, tools, constants, calculus) ?? { rule: 'omitted', formulas: [], from: [], closed: false, children: [] }
    )
  }

  // Contradictory premises entail everything, so say so and name the ones that clash.
  const clashing = follows(formulas(premises))
  if (clashing) {
    const clash = reduce()
    return answer({ status: 'valid', warnings: ['inconsistent-premises'], conflict: clash.map((p) => p.id), proof: prove(clash), ...extras() })
  }
  const needed = reduce(conclusion)
  const needless = premises.filter((p) => !needed.includes(p)).map((p) => p.id)
  return answer({
    status: 'valid',
    warnings: [
      ...(clashing === undefined ? (['consistency-unknown'] as const) : []),
      ...(!needless.length ? [] : needed.length ? (['needless-premises'] as const) : (['tautological-conclusion'] as const)),
    ],
    ...(needless.length && needed.length ? { needless } : {}),
    proof: prove(needed, conclusion),
    ...extras(),
  })
}
