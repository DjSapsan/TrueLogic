import { LIMITS, matches, parts, schema, type Formula, type Kind, type Label, type Logic, type Names, type Op, type ParseResult, type Schema, type Term } from '../contract'
import { areDefinitions, blocks, unfold, type Definition } from './define'

/** A formula under construction. Defined connectives have their symbol as `op`, not listed in the type. `text` is typing that is not a formula yet; blank, it is an empty slot. */
export interface Draft {
  op: Op | Term['op'] | 'text'
  name?: string
  text?: string
  args?: Draft[]
}

/** The axioms, the premises, then the conclusion. */
export type Doc = { id: string; draft: Draft; axiom?: boolean; label?: Label }[]

/** Everything that is saved. */
export interface Work {
  doc: Doc
  logic: Logic
  names: Names
  defined: Definition[]
  /** The name of the theory that the axioms make up. */
  theory: string
}

/** Names of the saved argument and dictionary that are open. Kept beside the argument, not in it. */
export interface Opened {
  file: string
  dictionary: string
}

/** A row id, then operand indexes: `r1/0/1`. */
export type Path = string

/** Which operand of a dropped connective the formula under it becomes. */
export type Side = 0 | 1

/** What may stand in a place. */
export type Sort = 'formula' | 'term' | 'var'

export type Parse = (text: string, sort: Sort) => ParseResult<Formula | Term>

export const sortOf = (op: Draft['op'], index: number): Sort => {
  if (op === 'pred' || op === 'eq') return 'term'
  return (op === 'forall' || op === 'exists') && index === 0 ? 'var' : 'formula'
}
const accepts = (sort: Sort, { op }: Draft) =>
  op === 'var' ? sort !== 'formula' : op === 'const' ? sort === 'term' : sort === 'formula'
export const isTerm = (d: Draft) => !accepts('formula', d)

let ids = 0
export const slot: Draft = { op: 'text', text: '' }
export const isSlot = (d: Draft | undefined) => d?.op === 'text' && !d.text?.trim()
export const newRow = (draft = slot, axiom = false, label?: Label): Doc[number] => ({ id: `r${++ids}`, draft, axiom, ...(label && { label }) })
export const blank = (): Doc => [newRow()]
export const within = (path: Path, outer: Path) => path === outer || path.startsWith(`${outer}/`)
export const sameRow = (a: Path, b: Path) => a.split('/')[0] === b.split('/')[0]

export function get(doc: Doc, path: Path): Draft | undefined {
  const [id, ...steps] = path.split('/')
  return steps.reduce<Draft | undefined>((d, i) => d?.args?.[+i], doc.find((r) => r.id === id)?.draft)
}

const outside = (path: Path) => path.slice(0, path.lastIndexOf('/'))
export const sortAt = (doc: Doc, path: Path): Sort =>
  path.includes('/') ? sortOf(get(doc, outside(path))!.op, +path.slice(path.lastIndexOf('/') + 1)) : 'formula'

/** The place itself or the nearest around it where the block may go. */
export function host(doc: Doc, path: Path, block: Draft): Path | undefined {
  while (!accepts(sortAt(doc, path), block)) {
    if (!path.includes('/')) return
    path = outside(path)
  }
  return path
}

export function set(doc: Doc, path: Path, draft: Draft): Doc {
  const [id, ...steps] = path.split('/')
  const put = (d: Draft, [i, ...rest]: string[]): Draft =>
    i === undefined ? draft : { ...d, args: d.args!.map((a, j) => (j === +i ? put(a, rest) : a)) }
  return doc.map((r) => (r.id === id ? { ...r, draft: put(r.draft, steps) } : r))
}

/** Every block and slot in reading order, outer before inner. */
export const walk = (draft: Draft, path: Path): [Path, Draft][] => [
  [path, draft],
  ...(draft.args ?? []).flatMap((a, i) => walk(a, `${path}/${i}`)),
]

/** Paths of the slots still to be filled. */
export const gaps = (draft: Draft, path: Path) => walk(draft, path).flatMap(([p, d]) => (d.op === 'text' ? [p] : []))

/** Where to continue after changing `path`: the next gap in its row, or `path` itself. */
export function nextGap(doc: Doc, path: Path): Path {
  const row = doc.find((r) => within(path, r.id))
  if (!row) return path
  const all = walk(row.draft, row.id)
  const at = all.findIndex(([p]) => p === path)
  return [...all.slice(at), ...all.slice(0, at)].find(([, d]) => d.op === 'text')?.[0] ?? path
}

/** The empty slots of a block that could take in the target it lands on. */
export const openFor = (target: Draft, block: Draft) =>
  isSlot(target) ? [] : (block.args ?? []).flatMap((a, i) => (isSlot(a) && accepts(sortOf(block.op, i), target) ? [i] : []))

/** A block with an empty slot takes in the formula it lands on; any other block replaces it. */
export function land(target: Draft, block: Draft, side: Side): Draft {
  const open = openFor(target, block)
  if (!open.length) return block
  const into = open.includes(side) ? side : open[0]
  return { ...block, args: block.args!.map((a, i) => (i === into ? target : a)) }
}

/** To another row a block is copied, and so is the variable of a quantifier. Within its row it swaps places with the target, or replaces a formula around it. */
export function move(doc: Doc, from: Path, to: Path, side: Side): Doc {
  const block = get(doc, from)
  if (!block || within(to, from)) return doc
  if (!sameRow(from, to) || sortAt(doc, from) === 'var') return set(doc, to, land(get(doc, to)!, block, side))
  const outward = within(from, to)
  if (outward) doc = set(doc, from, slot)
  const target = get(doc, to)!
  const landed = land(target, block, side)
  if (!outward) doc = set(doc, from, landed === block ? target : slot)
  return set(doc, to, landed)
}

/** Deleting a block leaves a slot, deleting a slot removes what it belongs to, deleting an empty premise removes the row. */
export function erase(doc: Doc, path: Path): [Doc, Path] {
  if (!isSlot(get(doc, path))) return [set(doc, path, slot), path]
  const steps = path.split('/')
  const i = +steps.pop()!
  if (steps.length) {
    const parent = steps.join('/')
    const { op, name, args } = get(doc, parent)!
    if (op === 'pred' && args!.length > 1) return [set(doc, parent, { op, name, args: args!.toSpliced(i, 1) }), parent]
    const other = args![1 - i]
    return [set(doc, parent, other && accepts('formula', other) && op !== 'eq' ? other : slot), parent]
  }
  const at = doc.findIndex((r) => r.id === path)
  if (at === doc.length - 1) return [doc, path]
  const rest = doc.toSpliced(at, 1)
  const before = rest[at - 1]
  return [rest, (before && !!before.axiom === !!doc[at]!.axiom ? before : rest[at]!).id]
}

/** Turns typing that has become a formula into blocks. */
export function settle(d: Draft, parse: Parse, sort: Sort = 'formula'): Draft {
  if (isSlot(d)) return slot
  if (d.op === 'text') {
    const parsed = parse(d.text!, sort)
    return parsed.ok ? parsed.formula : d
  }
  return d.args ? { ...d, args: d.args.map((a, i) => settle(a, parse, sortOf(d.op, i))) } : d
}

/** The formula or term with its defined connectives, or null while something is missing. */
export function complete(draft: Draft, parse: Parse, sort: Sort = 'formula'): Formula | Term | null {
  const settled = settle(draft, parse, sort)
  return gaps(settled, '').length ? null : (settled as Formula | Term)
}

/** The formula in the connectives of the logic; also null if that makes it too large. */
export function formulaOf(draft: Draft, parse: Parse, defined: Definition[]): Formula | null {
  const folded = complete(draft, parse)
  if (!folded || (defined.length && !fits([folded], defined))) return null
  return unfold(folded, defined) as Formula
}

export const not = (f: Formula): Formula => ({ op: 'not', args: [f] })

export function relabel(f: Formula, label: (kind: Kind, symbol: string) => string): Formula {
  if (f.op === 'atom') {
    const name = label('atom', f.name)
    return { op: 'atom', name: /\s/.test(name) ? `“${name}”` : name }
  }
  if (f.op === 'pred' || f.op === 'eq') {
    const args = f.args.map((a) => (a.op === 'const' ? { ...a, name: label('const', a.name) } : a))
    return (f.op === 'pred' ? { ...f, name: label('pred', f.name), args } : { ...f, args }) as Formula
  }
  const args = parts(f).map((p) => relabel(p, label))
  return args.length ? ({ ...f, args: f.op === 'forall' || f.op === 'exists' ? [f.args[0], ...args] : args } as Formula) : f
}

const needsFirstOrder = (draft: Draft) =>
  walk(draft, '').some(([, { op }]) => op === 'pred' || op === 'eq' || op === 'forall' || op === 'exists')
const needsModal = (draft: Draft) => walk(draft, '').some(([, { op }]) => op === 'box' || op === 'diamond')
/** What a logic lacks for these blocks, if anything. */
export const lacks = ({ firstOrder, connectives }: Logic, ...drafts: Draft[]): 'first-order' | 'modal' | null =>
  !firstOrder && drafts.some(needsFirstOrder) ? 'first-order' : !connectives.some((c) => c.op === 'box') && drafts.some(needsModal) ? 'modal' : null
export const allows = (logic: Logic, doc: Doc) => !lacks(logic, ...doc.map((r) => r.draft))

const inner = (d: Draft) => (d.args ?? []).filter((_, i) => sortOf(d.op, i) === 'formula')
interface Extent {
  size: number
  depth: number
}
/** The most it can take, folded, unfolded or in part, without unfolding it. `places`: what the letters of a definition stand for. */
function extent(d: Draft, defined: Definition[], places?: Record<string, Extent>): Extent {
  if (places && d.op === 'atom') return places[d.name!]!
  const parts = inner(d).map((a) => extent(a, defined, places))
  const definition = places ? undefined : defined.find((c) => c.symbol === d.op)
  const folded = { size: parts.reduce((sum, a) => sum + a.size, 1), depth: 1 + Math.max(0, ...parts.map((a) => a.depth)) }
  if (!definition) return folded
  const unfolded = extent(definition.formula, [], { p: parts[0]!, q: parts[1]! })
  return { size: Math.max(folded.size, unfolded.size), depth: Math.max(folded.depth, unfolded.depth) }
}

/** Whether the formulas are within the limits, also once their defined connectives are unfolded. */
export function fits(drafts: Draft[], defined: Definition[] = []): boolean {
  const all = drafts.map((d) => extent(d, defined))
  return all.every((e) => e.depth <= LIMITS.depth) && all.reduce((sum, e) => sum + e.size, 0) <= LIMITS.nodes
}

const typed: Schema = {
  type: 'object',
  required: ['op', 'text'],
  additionalProperties: false,
  properties: { op: { enum: ['text'] }, text: { type: 'string', maxLength: LIMITS.chars } },
}
const stored = (defined: Definition[]): Schema => ({
  type: 'object',
  required: ['v', 'rows'],
  additionalProperties: false,
  properties: {
    v: { enum: [1] },
    logic: { type: 'string' },
    names: { $ref: '#/$defs/names' },
    connectives: { type: 'array' },
    theory: {
      type: 'object',
      required: ['name', 'axioms'],
      additionalProperties: false,
      properties: { name: { type: 'string', maxLength: 100 }, axioms: { type: 'array', items: { $ref: '#/$defs/formula' } }, labels: { $ref: '#/$defs/labels' } },
    },
    rows: { type: 'array', minItems: 1, items: { $ref: '#/$defs/formula' } },
  },
  $defs: {
    ...schema.$defs,
    ...Object.fromEntries(['formula', 'term', 'variable'].map((name) => [name, { oneOf: [...schema.$defs[name]!.oneOf!, typed, ...(name === 'formula' ? blocks(defined) : [])] }])),
  },
})

export function pack({ doc, logic, names, defined, theory }: Work): string {
  const drafts = (axiom: boolean) => doc.filter((r) => !!r.axiom === axiom).map((r) => r.draft)
  const axioms = drafts(true)
  const labels = doc.filter((r) => r.axiom).map((r) => r.label ?? {})
  return JSON.stringify({
    v: 1,
    logic: logic.id,
    ...(Object.keys(names).length && { names }),
    ...(defined.length && { connectives: defined }),
    ...((theory || axioms.length) && { theory: { name: theory, axioms, ...(labels.some((l) => Object.keys(l).length) && { labels }) } }),
    rows: drafts(false),
  })
}

/** Stored data is untrusted: anything malformed or oversized gives null. */
export function unpack(json: string | null, logics: Logic[]): Work | null {
  if (json && json.length > LIMITS.saved) return null
  try {
    const data = JSON.parse(json ?? '')
    const defined: unknown = data?.connectives ?? []
    if (!areDefinitions(defined) || !matches(stored(defined), data)) return null
    const { rows, names = {}, theory = { name: '', axioms: [] } } = data
    if (!fits([...theory.axioms, ...rows], defined) || defined.some((d) => !fits([d.formula]))) return null
    const doc: Doc = [...theory.axioms.map((d: Draft, i: number) => newRow(d, true, theory.labels?.[i])), ...rows.map((d: Draft) => newRow(d))]
    // work saved before there was a choice names no logic
    const logic = logics.find((l) => l.id === (data.logic ?? logics[0]!.id))
    return logic && allows(logic, doc) ? { doc, logic, names, defined, theory: theory.name } : null
  } catch {
    return null
  }
}

export const closed: Opened = { file: '', dictionary: '' }
const name: Schema = { type: 'string', maxLength: 100 }
const openedShape: Schema = { type: 'object', required: ['file', 'dictionary'], additionalProperties: false, properties: { file: name, dictionary: name } }

/** Stored data is untrusted, and once was only a name. */
export function unpackOpened(json: string | null): Opened {
  try {
    const data = JSON.parse(json ?? '')
    return matches(openedShape, data) ? data : closed
  } catch {
    return closed
  }
}
