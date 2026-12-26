import { LIMITS, type Formula, type Proof, type TruthValue } from '../contract'
import { free, type Interner, type Quantified } from './intern'

/** Equal formulas must be the same object: branches compare them by identity. */
export type Signed = [formula: Formula, sign: boolean]
/** The line on which a formula stands, negative if it stands there as false. */
type Lines = Map<Formula, number>

/** “¬p is true” and “p is false” are one thing, so only the latter is used. */
const plain = ([f, sign]: Signed): Signed => (f.op === 'not' && sign ? [f.args[0], false] : [f, sign])

export interface Calculus {
  /** The branches a signed formula splits into. No branch means it cannot hold. */
  expand(signed: Signed): Signed[][]
  /** The name of that rule. */
  name(signed: Signed): string
  plain(signed: Signed): Signed
  /** Formulas that cannot have the same sign as this one. */
  against(signed: Signed): Formula[]
  /** Whether “not true” differs from “false”. */
  signs: boolean
}

function remember(rule: (signed: Signed) => Signed[][]) {
  const known = new WeakMap<Formula, Signed[][][]>()
  return ([f, sign]: Signed): Signed[][] => {
    let both = known.get(f)
    if (!both) known.set(f, (both = []))
    return (both[Number(sign)] ??= rule([f, sign]))
  }
}

export const classical: Calculus = {
  expand: remember((signed) => rule(signed).map((branch) => branch.map(plain))),
  name: ([f, sign]) => `${f.op}-${sign}`,
  plain,
  against: () => [],
  signs: false,
}

/**
 * Three truth values (Priest’s tableaux): a sign says whether a formula is true, and whether it is false is asked of
 * its negation. K3 has gaps, statements neither true nor false; LP has gluts, statements that are both.
 */
export function threeValued({ make, not }: Pick<Interner, 'make' | 'not'>, { gaps = false, gluts = false }): Calculus {
  // identity has no third value
  const plain = ([f, sign]: Signed): Signed => (f.op === 'not' && f.args[0].op === 'eq' ? [f.args[0], !sign] : [f, sign])
  const expand = ([f, sign]: Signed): Signed[][] => {
    const all = (...list: Formula[]) => [list.map((g): Signed => [g, sign])]
    const one = (...list: Formula[]) => list.map((g): Signed[] => [[g, sign]])
    const each = (g: Formula, h: Formula) => (sign ? all(g, h) : one(g, h))
    const either = (g: Formula, h: Formula) => (sign ? one(g, h) : all(g, h))
    switch (f.op) {
      case 'top':
        return sign ? [[]] : []
      case 'bottom':
        return sign ? [] : [[]]
      case 'and':
        return each(...f.args)
      case 'or':
        return either(...f.args)
      case 'imp':
        return either(not(f.args[0]), f.args[1])
      case 'iff': {
        const [a, b] = f.args
        return sign ? [...all(a, b), ...all(not(a), not(b))] : [...all(not(a), b), ...all(a, not(b))]
      }
      case 'not':
        break
      default:
        return [[]]
    }
    const g = f.args[0]
    switch (g.op) {
      case 'top':
        return sign ? [] : [[]]
      case 'bottom':
        return sign ? [[]] : []
      case 'not':
        return all(g.args[0])
      case 'and':
        return either(not(g.args[0]), not(g.args[1]))
      case 'or':
        return each(not(g.args[0]), not(g.args[1]))
      case 'imp':
        return each(g.args[0], not(g.args[1]))
      case 'forall':
      case 'exists':
        return all(make({ op: g.op === 'forall' ? 'exists' : 'forall', args: [g.args[0], not(g.args[1])] }))
      case 'iff': {
        const [a, b] = g.args
        return sign ? [...all(a, not(b)), ...all(not(a), b)] : [...all(a, b), ...all(not(a), not(b))]
      }
      default:
        return [[]]
    }
  }
  return {
    expand: remember((signed) => expand(signed).map((branch) => branch.map(plain))),
    name: ([f, sign]) => (f.op === 'not' ? (f.args[0].op === 'forall' || f.args[0].op === 'exists' ? 'quantifier-negation' : `${f.args[0].op}-${sign ? 'false' : 'not-false'}`) : `${f.op}-${sign ? 'true' : 'not-true'}`),
    plain,
    against: ([f, sign]) => ((sign ? gluts : gaps) ? [] : f.op === 'not' ? [not(f), f.args[0]] : [not(f)]),
    signs: true,
  }
}

/** The values that an open branch gives to atoms: the third one only where it must. */
export function valuation(branch: Signed[], atoms: Formula[], not: Interner['not']): TruthValue[] {
  const signs = new Map(branch)
  return atoms.map((atom) => {
    const [yes, no] = [signs.get(atom), signs.get(not(atom))]
    if (yes === no && yes !== undefined) return yes ? 'both' : 'neither'
    return yes === true || no === false
  })
}

function rule([f, sign]: Signed): Signed[][] {
  switch (f.op) {
    case 'atom':
    case 'pred':
    case 'eq':
    case 'forall':
    case 'exists':
    case 'box':
    case 'diamond':
      return [[]]
    case 'top':
      return sign ? [[]] : []
    case 'bottom':
      return sign ? [] : [[]]
    case 'not':
      return [[[f.args[0], !sign]]]
  }
  const [a, b] = f.args
  switch (f.op) {
    case 'and':
      return sign ? [[[a, true], [b, true]]] : [[[a, false]], [[b, false]]]
    case 'or':
      return sign ? [[[a, true]], [[b, true]]] : [[[a, false], [b, false]]]
    case 'imp':
      return sign ? [[[a, false]], [[b, true]]] : [[[a, true], [b, false]]]
    case 'iff':
      return [[[a, sign], [b, true]], [[a, !sign], [b, false]]]
  }
}

const denied = (lines: Lines, [f, sign]: Signed, { against }: Calculus) =>
  (lines.has(f) && lines.get(f)! > 0 !== sign) || against([f, sign]).some((g) => lines.has(g) && lines.get(g)! > 0 === sign)

/** The branches not contradicted yet, or a single empty one if the formula already holds here. */
function options(signed: Signed, lines: Lines, calculus: Calculus): Signed[][] {
  const open = calculus.expand(signed).filter((branch) => !branch.some((s) => denied(lines, s, calculus)))
  return open.some((branch) => branch.every(([f]) => lines.has(f))) ? [[]] : open
}

type Link = [a: string, b: string, line: number]

/** The lines that make two names equal, or undefined. */
function path(links: Link[], from: string, to: string): number[] | undefined {
  const reached = new Map<string, number[]>([[from, []]])
  for (const [name, lines] of reached) {
    if (name === to) return lines
    for (const [a, b, line] of links) {
      if (a === name && !reached.has(b)) reached.set(b, [...lines, line])
      if (b === name && !reached.has(a)) reached.set(a, [...lines, line])
    }
  }
}

/** Lines that contradict each other once equal names are exchanged. */
function clash(lines: Lines, links: Link[], { against }: Calculus): number[] | undefined {
  const root = (name: string) => {
    const reached = new Set([name])
    for (const n of reached) for (const [a, b] of links) if (a === n || b === n) reached.add(a).add(b)
    return [...reached].sort()[0]!
  }
  const roots = new Map(links.flatMap(([a, b]) => [a, b]).map((name) => [name, root(name)]))
  const seen = new Map<string, [Predicate, number]>()
  for (const [f, line] of lines) {
    if (f.op === 'eq' && line < 0) {
      const equal = path(links, f.args[0].name, f.args[1].name)
      if (equal) return [line, ...equal]
    }
    const g = f.op === 'not' ? f.args[0] : f
    if (g.op !== 'pred') continue
    const key = [g.name, ...g.args.map((t) => roots.get(t.name) ?? t.name)].join(' ')
    const [denied, sign] = [f.op === 'not', line > 0]
    const [other, at] = seen.get(`${key} ${denied} ${!sign}`) ?? (against([f, sign]).length ? seen.get(`${key} ${!denied} ${sign}`) : undefined) ?? []
    if (other) return [at!, line, ...g.args.flatMap((t, i) => path(links, other.args[i]!.name, t.name)!)]
    seen.set(`${key} ${denied} ${sign}`, [g, line])
  }
}

type Predicate = Extract<Formula, { op: 'pred' }>

interface Branch {
  lines: Lines
  todo: Signed[]
  /** Something is so: needs a name of its own. */
  some: Signed[]
  /** Everything is so: `next` counts the names it has been applied to. */
  every: { signed: Signed; next: number }[]
  names: string[]
  links: Link[]
  /** Names introduced. */
  made: number
  /** A name was needed but no more were allowed, so an open branch proves nothing. */
  short: boolean
  node?: Proof
}

const RECORDED = 3000

/**
 * Looks for a branch on which all of `assumed` holds, with up to `extra` new names. `trace` records every step.
 * `short`: more names might settle it.
 */
function run(
  assumed: Signed[],
  deadline: number,
  trace: boolean,
  { instance, fresh }: Interner,
  constants: string[],
  extra: number,
  calculus: Calculus,
): { open?: Signed[]; root?: Proof } | 'timeout' | 'short' {
  const { expand, plain } = calculus
  const stack: Branch[] = []
  let root: Proof | undefined
  let line = 0
  let steps = 0

  const step = (rule: string, from: number[], parent?: Proof): Proof | undefined => {
    if (!trace) return
    steps++
    const lines = [...new Set(from.map((n) => `${Math.abs(n)}`))]
    const node = { rule, formulas: [], ids: [], from: lines, closed: false, children: [], ...(calculus.signs && { signs: [] }) }
    if (parent) parent.children.push(node)
    else root = node
    return node
  }
  const close = (from: number[], parent?: Proof) => {
    const end = step('contradiction', from, parent)
    if (end) end.closed = true
  }
  /** Adds formulas to a branch; false if that contradicts it. */
  const extend = ({ lines, todo, some, every, links, node }: Branch, added: Signed[]) => {
    for (const [f, sign] of added) {
      const seen = lines.get(f)
      if (seen !== undefined && seen > 0 === sign) continue
      line++
      node?.formulas.push(sign || calculus.signs ? f : { op: 'not', args: [f] })
      node?.signs?.push(sign)
      node?.ids!.push(`${line}`)
      if (seen !== undefined) {
        close([seen, line], node)
        return false
      }
      lines.set(f, sign ? line : -line)
      const other = calculus.against([f, sign]).find((g) => lines.has(g) && lines.get(g)! > 0 === sign)
      if (other) {
        close([lines.get(other)!, line], node)
        return false
      }
      if (f.op === 'forall' || f.op === 'exists') {
        if ((f.op === 'forall') === sign) every.push({ signed: [f, sign], next: 0 })
        else some.push([f, sign])
      } else if (f.op === 'eq' || f.op === 'pred' || (calculus.signs && f.op === 'not' && f.args[0].op === 'pred')) {
        if (f.op === 'eq' && sign) links.push([f.args[0].name, f.args[1].name, line])
        const lost = f.op === 'eq' || links.length ? clash(lines, links, calculus) : undefined
        if (lost) {
          close(lost, node)
          return false
        }
      } else todo.push([f, sign])
    }
    return true
  }
  /** Applies a quantified formula to a name; undefined if none is left to apply. */
  const quantified = (branch: Branch): { signed: Signed; added: Signed } | undefined => {
    const { lines, some, every, names } = branch
    const holds = ([f, sign]: Signed) => lines.has(f) && lines.get(f)! > 0 === sign
    const about = ([f, sign]: Signed, name: string) => plain([instance(f as Quantified, name), sign])
    const introduce = () => {
      names.push(fresh(branch.made++))
      return names.at(-1)!
    }
    for (let signed; (signed = some.shift()); ) {
      if (names.some((name) => holds(about(signed!, name)))) continue
      const [f] = signed as [Quantified, boolean]
      if (names[0] && !free(f.args[1]).includes(f.args[0].name)) return { signed, added: about(signed, names[0]) }
      if (branch.made < extra) return { signed, added: about(signed, introduce()) }
      branch.short = true
    }
    if (every.length && !names.length) introduce()
    // The least used comes first, or one that keeps asking for new names would starve the others.
    for (let rule; (rule = every.reduce((a, b) => (b.next < a.next ? b : a), every[0]!)) && rule.next < names.length; ) {
      const added = about(rule.signed, names[rule.next++]!)
      if (!holds(added)) return { signed: rule.signed, added }
    }
  }

  const node = step('assumption', [])
  const first: Branch = { lines: new Map(), todo: [], some: [], every: [], names: [...constants], links: [], made: 0, short: false, node }
  if (extend(first, assumed.map(plain))) stack.push(first)

  for (let branch; (branch = stack.pop()); ) {
    if (performance.now() > deadline || steps > RECORDED) return 'timeout'
    const { lines, todo, node } = branch
    let at = todo.length - 1
    let best = at < 0 ? undefined : options(todo[at]!, lines, calculus)
    for (let i = at - 1; i >= 0 && best!.length > 1; i--) {
      const other = options(todo[i]!, lines, calculus)
      if (other.length < best!.length) [at, best] = [i, other]
    }
    if (!best || best.length > 1) {
      const next = quantified(branch)
      if (next) {
        const [f, sign] = next.signed
        const child = { ...branch, node: step(`${f.op}-${sign}`, [lines.get(f)!], node) }
        if (extend(child, [next.added])) stack.push(child)
        continue
      }
    }
    if (!best) return branch.short ? 'short' : { open: [...lines].map(([f, n]) => [f, n > 0]) }
    const [signed] = todo.splice(at, 1) as [Signed]
    if (best.length === 1 && !best[0]!.length) {
      stack.push(branch)
      continue
    }
    const from = lines.get(signed[0])!
    const parts = trace ? expand(signed) : best
    if (!parts.length) close([from], node)
    const next = parts.map((added) => {
      const child = { ...branch, node: step(calculus.name(signed), [from], node) }
      if (parts.length > 1) {
        child.lines = new Map(lines)
        child.todo = [...todo]
        child.some = [...branch.some]
        child.every = branch.every.map((rule) => ({ ...rule }))
        child.names = [...branch.names]
        child.links = [...branch.links]
      }
      return extend(child, added) ? [child] : []
    })
    stack.push(...next.flat().reverse())
  }
  return { root }
}

/** Drops the steps nothing was concluded from; returns the lines the proof below `node` still needs. */
export function prune(node: Proof): Set<string> {
  const needs = new Set(node.from)
  if (node.closed) return needs
  for (;;) {
    const below = node.children.map((child) => ({ child, lines: prune(child) }))
    const idle = below.find(({ child, lines }) => !child.closed && !child.ids!.some((id) => lines.has(id)))
    if (idle) {
      node.children = idle.child.children
      continue
    }
    for (const { child, lines } of below) {
      for (const id of lines) if (!child.ids!.includes(id)) needs.add(id)
    }
    return needs
  }
}

export function renumber(root: Proof): number {
  const numbers = new Map<string, string>()
  let steps = 0
  const visit = (node: Proof) => {
    steps++
    node.from = node.from.map((id) => numbers.get(id)!)
    node.ids = node.ids!.map((id) => {
      numbers.set(id, `${numbers.size + 1}`)
      return numbers.get(id)!
    })
    node.children.forEach(visit)
  }
  visit(root)
  return steps
}

/** An open branch, or why there is none. */
export function search(assumed: Signed[], deadline: number, tools: Interner, constants: string[] = [], extra = 0, calculus = classical): Signed[] | 'closed' | 'timeout' | 'short' {
  const result = run(assumed, deadline, false, tools, constants, extra, calculus)
  return typeof result === 'string' ? result : (result.open ?? 'closed')
}

/** The closed tableau, unless it takes too long. */
export function refutation(assumed: Signed[], deadline: number, tools: Interner, constants: string[] = [], calculus = classical): Proof | undefined {
  for (let extra = 0; ; extra++) {
    const result = run(assumed, deadline, true, tools, constants, extra, calculus)
    if (result === 'short') continue
    if (result === 'timeout' || !result.root || result.open) return
    prune(result.root)
    return renumber(result.root) > LIMITS.steps ? undefined : result.root
  }
}
