import { LIMITS, parts, type Formula, type LimitCode, type Logic, type Proof, type Request, type Response } from '../contract'
import { derive } from './derive'
import { fallacies } from './fallacies'
import type { Interner } from './intern'
import { classical, prune, renumber, search, type Signed } from './tableau'

type Frame = NonNullable<Logic['frame']>
type Premises = Request['premises']

/** Worlds are 0, 1, …; an argument fails at world 0. `sees` already has all pairs that the frame asks for. */
export interface Model {
  sees: boolean[][]
  facts: Set<string>[]
}

/** Whether a formula is true at a world. In intuitionistic logic → and ¬ speak of all worlds seen. */
export function forcing({ sees, facts }: Model, frame: Frame) {
  const known = new Map<Formula, boolean[]>()
  const all = facts.map((_, i) => i)
  const constructive = frame === 'intuitionistic'
  const value = (f: Formula): boolean[] => {
    let row = known.get(f)
    if (row) return row
    const [a, b] = parts(f).map(value) as [boolean[], boolean[]]
    const everywhere = (test: (v: number) => boolean) => all.map((w) => all.every((v) => !(constructive ? sees[w]![v] : v === w) || test(v)))
    switch (f.op) {
      case 'atom':
        row = facts.map((set) => set.has(f.name))
        break
      case 'top':
        row = all.map(() => true)
        break
      case 'and':
        row = all.map((w) => a[w]! && b[w]!)
        break
      case 'or':
        row = all.map((w) => a[w]! || b[w]!)
        break
      case 'not':
        row = everywhere((v) => !a[v])
        break
      case 'imp':
        row = everywhere((v) => !a[v] || b[v]!)
        break
      case 'iff':
        row = everywhere((v) => a[v] === b[v])
        break
      case 'box':
        row = all.map((w) => all.every((v) => !sees[w]![v] || a[v]!))
        break
      case 'diamond':
        row = all.map((w) => all.some((v) => sees[w]![v] && a[v]!))
        break
      default:
        row = all.map(() => false)
    }
    known.set(f, row)
    return row
  }
  return (f: Formula, world: number) => value(f)[world]!
}

/** A signed formula at world `at`, to be applied to world `to`. */
interface Item {
  signed: Signed
  at: number
  to: number
}
interface World {
  /** Line numbers, negative where the formula is not true. */
  lines: Map<Formula, number>
  /** The worlds it was reached through, itself last. */
  path: number[]
  /** The line that brought it in. */
  origin: number
  /** Another world that can stand in for this one. */
  like?: number
}
interface Branch {
  worlds: World[]
  todo: Item[]
  /** Hold for every world seen. */
  wide: Item[]
  /** Ask for a world. */
  some: Item[]
  node?: Proof
}

/** The splits that something was concluded under. */
type Deps = Set<number>

const RECORDED = 3000
const WORLDS = 200
/** Splits inside each other. */
const DEEP = 1500

const within = <T>(some: Set<T>, all: Set<T>) => some.size <= all.size && [...some].every((x) => all.has(x))

/** A labelled tableau: looks for a model where all of `assumed` holds at the first world. `trace` records every step. */
function run(assumed: Signed[], frame: Frame, deadline: number, trace: boolean, { make }: Interner): { model?: Model; root?: Proof } | 'timeout' {
  const constructive = frame === 'intuitionistic'
  let root: Proof | undefined
  let line = 0
  let steps = 0
  let splits = 0
  /** By line. */
  const deps: Deps[] = [new Set()]
  const under = (...lines: number[]): Deps => new Set(lines.flatMap((n) => [...deps[Math.abs(n)]!]))

  const passes = frame === 's4' || constructive
  const sees = ({ worlds }: Branch, from: number, to: number) => {
    const { path } = worlds[to]!
    if (frame === 's5') return true
    if (passes) return path.includes(from)
    return path.at(-2) === from || (frame === 't' && from === to)
  }
  /** The line from which it is known that a formula has this sign at a world. What is true stays true in later intuitionistic worlds. */
  const find = ({ worlds }: Branch, [f, sign]: Signed, at: number): number | undefined => {
    const own = (w: World) => {
      const n = w.lines.get(f)
      return n !== undefined && n > 0 === sign ? n : undefined
    }
    if (!constructive) return own(worlds[at]!)
    const near = sign ? worlds[at]!.path.map((i) => worlds[i]!) : worlds.filter((w) => w.path.includes(at))
    for (const w of near) if (own(w) !== undefined) return own(w)
  }
  const plain = (signed: Signed) => (constructive ? signed : classical.plain(signed))

  const kind = ([f, sign]: Signed): 'wide' | 'some' | 'here' => {
    const universal = constructive ? f.op === 'imp' || f.op === 'not' : f.op === 'box' || f.op === 'diamond'
    return !universal ? 'here' : sign === (f.op !== 'diamond') ? 'wide' : 'some'
  }
  const expand = ([f, sign]: Signed): Signed[][] => {
    if (f.op === 'box' || f.op === 'diamond') return [[plain([f.args[0], sign])]]
    if (!constructive) return classical.expand([f, sign])
    const [a, b] = parts(f) as [Formula, Formula]
    switch (f.op) {
      case 'and':
        return sign ? [[[a, true], [b, true]]] : [[[a, false]], [[b, false]]]
      case 'or':
        return sign ? [[[a, true]], [[b, true]]] : [[[a, false], [b, false]]]
      case 'imp':
        return [[[a, false]], [[b, true]]]
      case 'not':
        return [[[a, false]]]
      case 'iff': {
        const both = [make({ op: 'imp', args: [a, b] }), make({ op: 'imp', args: [b, a] })]
        return sign ? [both.map((g): Signed => [g, true])] : both.map((g): Signed[] => [[g, false]])
      }
      case 'top':
        return sign ? [[]] : []
      case 'bottom':
        return sign ? [] : [[]]
      default:
        return [[]]
    }
  }
  const name = ([f, sign]: Signed) => {
    if (!constructive) return classical.name([f, sign])
    return `${f.op === 'imp' || f.op === 'not' || f.op === 'iff' ? 'later-' : ''}${f.op}-${sign ? 'true' : 'not-true'}`
  }

  const step = (rule: string, from: number[], parent?: Proof): Proof | undefined => {
    if (!trace) return
    steps++
    const lines = [...new Set(from.filter(Boolean).map((n) => `${Math.abs(n)}`))]
    const node: Proof = { rule, formulas: [], ids: [], worlds: [], from: lines, closed: false, children: [], ...(constructive && { signs: [] }) }
    if (parent) parent.children.push(node)
    else root = node
    return node
  }
  const close = (rule: string, from: number[], parent?: Proof) => {
    const end = step(rule, from, parent)
    if (end) end.closed = true
  }
  /** Adds formulas to a world; if that contradicts the branch, returns on which splits this depends. */
  const extend = (branch: Branch, added: Signed[], to: number, given: Deps): Deps | undefined => {
    const { worlds, todo, wide, some, node } = branch
    for (const [f, sign] of added) {
      if (find(branch, [f, sign], to) !== undefined) continue
      line++
      deps[line] = given
      node?.formulas.push(sign || constructive ? f : { op: 'not', args: [f] })
      node?.signs?.push(sign)
      node?.ids!.push(`${line}`)
      node?.worlds!.push(`${to}`)
      const other = find(branch, [f, !sign], to)
      if (other !== undefined) {
        close(worlds[to]!.lines.get(f) === other ? 'contradiction' : 'persistence', [other, line], node)
        return under(other, line)
      }
      worlds[to]!.lines.set(f, sign ? line : -line)
      const item: Item = { signed: [f, sign], at: to, to }
      const what = kind([f, sign])
      if (what === 'some') some.push(item)
      else if (what === 'here') {
        if (f.op !== 'atom') todo.push(item)
      } else {
        wide.push(item)
        worlds.forEach((_, v) => sees(branch, to, v) && todo.push({ ...item, to: v }))
      }
    }
  }
  /** The cases not contradicted yet, or a single empty one if the formula already holds; `against`: lines that rule out the others. */
  const options = (branch: Branch, { signed, to }: Item): { open: Signed[][]; against: number[] } => {
    const against: number[] = []
    const open = expand(signed).filter((all) => {
      const no = all.map(([f, sign]) => find(branch, [f, !sign], to)).find((n) => n !== undefined)
      if (no !== undefined) against.push(no)
      return no === undefined
    })
    return { open: open.some((all) => all.every((s) => find(branch, s, to) !== undefined)) ? [[]] : open, against }
  }
  const lineOf = ({ worlds }: Branch, { signed: [f], at }: Item) => worlds[at]!.lines.get(f)!

  /** A world of which all that is asked of world `at` is asked too. Later steps add nothing to either, except in S5. */
  const double = ({ worlds, wide }: Branch, at: number): number | undefined => {
    const asked = (to: number) => {
      const { path, lines } = worlds[to]!
      const all = { true: new Set<Formula>(), false: new Set<Formula>() }
      if (passes) for (const { at, signed: [f, sign] } of wide) if (path.includes(at)) all[`${sign}`].add(f)
      if (constructive) for (const w of path) for (const [f, n] of worlds[w]!.lines) if (n > 0) all.true.add(f)
      for (const [f, n] of lines) all[`${n > 0}`].add(f)
      return all
    }
    const mine = asked(at)
    const found = worlds.findIndex((w, u) => {
      if (u === at || w.like !== undefined) return false
      const all = asked(u)
      return within(mine.true, all.true) && within(mine.false, all.false)
    })
    return found < 0 ? undefined : found
  }
  /** Gives a formula the world it asks for, unless there is one; `open` if none asks. */
  const reach = (branch: Branch): Deps | 'open' | undefined => {
    const { worlds, some, node } = branch
    for (let item; (item = some.pop()); ) {
      const { at, signed } = item
      const [f, sign] = signed
      const wanted: Signed[] = constructive
        ? [[parts(f)[0]!, true], ...(f.op === 'imp' ? [[f.args[1], false] as Signed] : [])]
        : [plain([parts(f)[0]!, sign])]
      if (worlds.some((_, v) => sees(branch, at, v) && wanted.every((s) => find(branch, s, v) !== undefined))) continue
      const from = lineOf(branch, item)
      const here = constructive ? find(branch, wanted[0]!, at) : undefined
      if (here !== undefined) {
        branch.node = step('later-consequent', [from, here], node)
        return extend(branch, wanted.slice(1), at, under(from, here))
      }
      if (frame !== 's5' && at && worlds.every((w) => w.path.at(-2) !== at)) {
        const like = double(branch, at)
        if (like !== undefined) {
          worlds[at]!.like = like
          continue
        }
      }
      branch.node = step(name(signed), [from], node)
      const to = worlds.length
      worlds.push({ lines: new Map(), path: [...worlds[at]!.path, to], origin: line + 1 })
      for (const w of branch.wide) if (sees(branch, w.at, to)) branch.todo.push({ ...w, to })
      return extend(branch, wanted, to, under(from))
    }
    return 'open'
  }

  /** A finished open branch, or the splits that its failure depends on: cases of any other split need not be tried. */
  const explore = (branch: Branch, depth: number): Branch | Deps => {
    for (;;) {
      if (performance.now() > deadline || steps > RECORDED || branch.worlds.length > WORLDS || depth > DEEP) throw 'timeout'
      const { todo, node } = branch
      if (!todo.length) {
        const result = reach(branch)
        if (result === 'open') return branch
        if (result) return result
        continue
      }
      let at = todo.length - 1
      let best = options(branch, todo[at]!)
      for (let i = at - 1; i >= 0 && best.open.length > 1; i--) {
        const other = options(branch, todo[i]!)
        if (other.open.length < best.open.length) [at, best] = [i, other]
      }
      const [item] = todo.splice(at, 1) as [Item]
      const { open, against } = best
      if (open.length === 1 && !open[0]!.length) continue
      const from = [lineOf(branch, item), ...(item.to === item.at ? [] : [branch.worlds[item.to]!.origin])]
      const given = under(...from, ...(trace ? [] : against))
      const cases = trace ? expand(item.signed) : open
      if (!cases.length) {
        close('contradiction', from, node)
        return given
      }
      if (cases.length === 1) {
        branch.node = step(name(item.signed), from, node)
        const lost = extend(branch, cases[0]!, item.to, given)
        if (lost) return lost
        continue
      }
      const split = ++splits
      const total = new Set(given)
      for (const added of cases) {
        const child: Branch = {
          worlds: branch.worlds.map((w) => ({ ...w, lines: new Map(w.lines) })),
          todo: [...todo],
          wide: [...branch.wide],
          some: [...branch.some],
          node: step(name(item.signed), from, node),
        }
        const result = extend(child, added, item.to, new Set([...given, split])) ?? explore(child, depth + 1)
        if (!(result instanceof Set)) return result
        if (!result.delete(split)) {
          if (node) node.children = [node.children.at(-1)!]
          return result
        }
        result.forEach((n) => total.add(n))
      }
      return total
    }
  }

  const first: Branch = { worlds: [{ lines: new Map(), path: [0], origin: 0 }], todo: [], wide: [], some: [], node: step('assumption', []) }
  try {
    const result = extend(first, assumed.map(plain), 0, new Set()) ?? explore(first, 0)
    return result instanceof Set ? { root } : { model: read(result, frame) }
  } catch (reason) {
    if (reason === 'timeout') return reason
    throw reason
  }
}

/** Lets each world see what those it sees do. */
function pass(sees: boolean[][]) {
  for (const [k, via] of sees.entries()) for (const row of sees) if (row[k]) via.forEach((yes, j) => yes && (row[j] = true))
}

/** The model that an open branch describes. */
function read({ worlds }: Branch, frame: Frame): Model {
  const kept = worlds.flatMap((w, i) => (w.like === undefined ? [i] : []))
  const place = (i: number): number => (worlds[i]!.like === undefined ? kept.indexOf(i) : place(worlds[i]!.like))
  const sees = kept.map((_, i) => kept.map((_, j) => frame === 's5' || (frame !== 'k' && i === j)))
  worlds.forEach(({ path }, i) => {
    if (path.length > 1) sees[place(path.at(-2)!)]![place(i)] = true
  })
  if (frame === 's4' || frame === 'intuitionistic')
    pass(sees)
  const facts = kept.map((i) => {
    const from = frame === 'intuitionistic' ? worlds[i]!.path.map((j) => worlds[j]!) : [worlds[i]!]
    return new Set(from.flatMap(({ lines }) => [...lines].flatMap(([f, n]) => (f.op === 'atom' && n > 0 ? f.name : []))))
  })
  return { sees, facts }
}

/** Leaves out worlds, or lets others stand in for them, as long as the model still does what it should. */
function shrink(model: Model, frame: Frame, works: (model: Model) => boolean, deadline: number): Model {
  const without = ({ sees, facts }: Model, i: number): Model => ({ sees: sees.toSpliced(i, 1).map((row) => row.toSpliced(i, 1)), facts: facts.toSpliced(i, 1) })
  const joined = ({ sees, facts }: Model, i: number, by: number): Model | undefined => {
    const more = sees.map((row) => row.map((yes, j) => yes || (j === by && row[i]!)))
    if (frame === 's4' || frame === 'intuitionistic') pass(more)
    if (frame === 'intuitionistic' && more.some((row, a) => row.some((yes, b) => yes && a !== b && (more[b]![a] || !within(facts[a]!, facts[b]!))))) return
    return without({ sees: more, facts }, i)
  }
  for (let i = model.facts.length - 1; i > 0; i--) {
    for (let by = -1; by < model.facts.length && performance.now() < deadline; by++) {
      const less = by === i ? undefined : by < 0 ? without(model, i) : joined(model, i, by)
      if (!less || !works(less)) continue
      model = less
      break
    }
  }
  const reached = new Set([0])
  for (const w of reached) model.sees[w]!.forEach((yes, v) => yes && reached.add(v))
  for (let i = model.facts.length - 1; i > 0; i--) if (!reached.has(i)) model = without(model, i)
  return model
}

/** The closed tableau, unless it takes too long. */
function refutation(assumed: Signed[], frame: Frame, deadline: number, tools: Interner, names: (count: number) => string[]): Proof | undefined {
  const result = run(assumed, frame, deadline, true, tools)
  if (result === 'timeout' || !result.root || result.model) return
  prune(result.root)
  if (renumber(result.root) > LIMITS.steps) return
  const order = new Map([['0', 0]])
  const visit = (node: Proof, work: (node: Proof) => void) => {
    work(node)
    node.children.forEach((child) => visit(child, work))
  }
  visit(result.root, (node) => node.worlds!.forEach((w) => order.has(w) || order.set(w, order.size)))
  const called = names(order.size)
  visit(result.root, (node) => (node.worlds = node.worlds!.map((w) => called[order.get(w)!]!)))
  return result.root
}

/** The values of all parts at the first world, and at the worlds they depend on. */
function explain(value: (f: Formula, world: number) => boolean, { sees }: Model, names: string[], frame: Frame, premises: Premises, conclusion: Formula): Proof {
  const constructive = frame === 'intuitionistic'
  let steps = 0
  const below = (f: Formula, w: number): [Formula, number][] => {
    const seen = names.flatMap((_, v) => (sees[w]![v] ? [v] : []))
    const args = parts(f)
    if (f.op === 'box' || f.op === 'diamond') {
      const all = seen.map((v): [Formula, number] => [args[0]!, v])
      const decisive = value(f, w) === (f.op === 'diamond') ? all.find(([g, v]) => value(g, v) === value(f, w)) : undefined
      return decisive ? [decisive] : all
    }
    if (!constructive || (f.op !== 'not' && f.op !== 'imp' && f.op !== 'iff')) return args.map((g) => [g, w])
    const [a, b] = args as [Formula, Formula]
    // For a true one, what makes it so at each world; for one that is not true, a world that shows it.
    const fails = (v: number) => (f.op === 'not' ? value(a, v) : f.op === 'imp' ? value(a, v) && !value(b, v) : value(a, v) !== value(b, v))
    const against = seen.find(fails)
    if (against !== undefined) return args.map((g) => [g, against])
    return seen.flatMap((v): [Formula, number][] => (f.op === 'iff' ? args.map((g) => [g, v]) : [!value(a, v) ? [a, v] : [b, v]]))
  }
  const show = (nested: boolean, f: Formula, w: number, id?: string): Proof => ({
    rule: value(f, w) ? 'true' : constructive ? 'not-true' : 'false',
    formulas: [f],
    worlds: [names[w]!],
    from: id === undefined ? [] : [id],
    closed: false,
    children: nested && ++steps <= LIMITS.steps ? below(f, w).map(([g, v]) => show(nested, g, v)) : [],
  })
  const all = (nested: boolean) => [...premises.map((p) => show(nested, p.formula, 0, p.id)), show(nested, conclusion, 0)]
  const children = all(true)
  return { rule: 'countermodel', formulas: [], from: [], closed: false, children: steps > LIMITS.steps ? all(false) : children }
}

/** How long a proof may still be looked for once the answer is known. */
const SECOND_OPINION = 200

interface Question {
  frame: Frame
  premises: Premises
  conclusion: Formula
  tools: Interner
  /** When to give up, by `performance.now()`. */
  deadline: number
}

/** Modal and intuitionistic propositional logic: what holds at a world of every model where the premises hold at that world. */
export function solveByWorlds({ frame, premises, conclusion, tools, deadline }: Question): Partial<Response> {
  const constructive = frame === 'intuitionistic'
  const formulas = (list: Premises) => list.map((p) => p.formula)
  const assume = (truths: Formula[], falsity?: Formula): Signed[] => [
    ...truths.map((f): Signed => [f, true]),
    ...(falsity ? [[falsity, false] as Signed] : []),
  ]
  const over = (code: LimitCode): Partial<Response> => ({ status: 'unknown', warnings: [code] })
  /** Names for worlds that are not letters of the argument. */
  const names = (count: number) => {
    const list: string[] = []
    for (let i = 1; list.length < count; i++) if (!tools.used.has(`w${i}`)) list.push(`w${i}`)
    return list
  }
  const truths = formulas(premises)

  // Intuitionistic logic proves nothing that classical logic does not, and one world is easier to grasp.
  const now = performance.now()
  const plainly = constructive && search(assume(truths, conclusion), now + (deadline - now) / 2, tools)
  const found = Array.isArray(plainly)
    ? { model: { sees: [[true]], facts: [new Set(plainly.flatMap(([f, sign]) => (f.op === 'atom' && sign ? f.name : [])))] } }
    : run(assume(truths, conclusion), frame, deadline, false, tools)
  if (found === 'timeout') return over('limit-time')

  if (found.model) {
    const refutes = (model: Model) => {
      const value = forcing(model, frame)
      return !value(conclusion, 0) && truths.every((f) => value(f, 0))
    }
    if (!refutes(found.model)) return { status: 'error', error: 'internal' }
    const model = shrink(found.model, frame, refutes, performance.now() + SECOND_OPINION)
    const called = names(model.facts.length)
    return {
      status: 'invalid',
      worlds: {
        frame,
        names: called,
        access: model.sees.flatMap((row, i) => row.flatMap((yes, j) => (yes ? [[i, j]] : []))),
        facts: model.facts.map((set) => [...set].sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))),
      },
      warnings: [...(plainly === 'closed' ? (['classically-valid'] as const) : []), ...fallacies(truths, conclusion)],
      proof: explain(forcing(model, frame), model, called, frame, premises, conclusion),
    }
  }

  const follows = (from: Formula[], falsity?: Formula): boolean | undefined => {
    const result = run(assume(from, falsity), frame, deadline, false, tools)
    return result === 'timeout' ? undefined : !result.model
  }
  /** Leaves out every premise that is not needed. */
  const reduce = (falsity?: Formula) =>
    premises.reduce((kept, p) => {
      const rest = kept.filter((o) => o !== p)
      return follows(formulas(rest), falsity) ? rest : kept
    }, premises)
  const prove = (from: Premises, goal?: Formula): Proof => {
    const until = Math.max(deadline, performance.now() + SECOND_OPINION)
    return (
      derive(from, goal, until, tools, [], false, constructive) ??
      refutation(assume(formulas(from), goal), frame, until, tools, names) ?? { rule: 'omitted', formulas: [], from: [], closed: false, children: [] }
    )
  }

  const clashing = follows(truths)
  if (clashing) {
    const clash = reduce()
    return { status: 'valid', warnings: ['inconsistent-premises'], conflict: clash.map((p) => p.id), proof: prove(clash) }
  }
  const needed = reduce(conclusion)
  const needless = premises.filter((p) => !needed.includes(p)).map((p) => p.id)
  return {
    status: 'valid',
    warnings: [
      ...(clashing === undefined ? (['consistency-unknown'] as const) : []),
      ...(!needless.length ? [] : needed.length ? (['needless-premises'] as const) : (['tautological-conclusion'] as const)),
    ],
    ...(needless.length && needed.length ? { needless } : {}),
    proof: prove(needed, conclusion),
  }
}
