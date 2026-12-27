import { tick } from 'svelte'
import { fault, LIMITS, parts, type Formula, type Kind, type Label, type Logic, type Names, type ParseCode, type ParseResult, type Syntax, wording } from '../contract'
import { i18n } from '../i18n/index.svelte'
import { defines, language, unfold, usable, type Definition } from './define'
import * as m from './model'
import type { Doc, Draft, Opened, Parse, Path, Side, Work } from './model'

export type Over = { path: Path; side: Side } | { row: number; axiom: boolean } | 'new' | 'axiom' | 'out' | null

export interface Drag {
  block: Draft
  /** Absent when the block comes from the palette. */
  from?: Path
  x: number
  y: number
  over: Over
}

interface State extends Work {
  opened: Opened
}
interface Snapshot extends State {
  selected: Path
}

const BURST = 1000
const HISTORY = 500
const KINDS: Kind[] = ['atom', 'const', 'pred']
const LETTERS = { atom: [...'pqrstuvw'], const: [...'abc'], var: [...'xyz'] }
const PREDICATES: [string, number][] = [['F', 1], ['G', 1], ['H', 1], ['R', 2]]

export class Editor {
  doc = $state.raw<Doc>([])
  logic: Logic = $state.raw()!
  names = $state.raw<Names>({})
  defined = $state.raw<Definition[]>([])
  theory = $state('')
  opened = $state.raw<Opened>(m.closed)
  /** Goes up when the argument is cleared or another one is loaded. */
  started = $state(0)
  selected = $state<Path>('')
  /** Where typing was left unfinished, so its problem is worth showing. */
  flagged = $state<Path>('')
  /** The last edit was refused: it would exceed LIMITS. */
  full = $state(false)
  drag = $state.raw<Drag | null>(null)
  /** Shows the axioms, and not only how many there are. */
  unfolded = $state(false)
  /** Shows names in place of symbols. */
  named = $state(false)
  #past = $state.raw<Snapshot[]>([])
  #future = $state.raw<Snapshot[]>([])
  /** What could be redone before the latest undo step. */
  #dropped: Snapshot[] = []
  /** The formula on which □ or ◇ may be typed, as two characters. */
  #operand = ''
  #typing = { path: '', until: 0 }

  constructor(
    readonly logics: Logic[],
    readonly syntax: Syntax,
    saved: string | null = null,
    opened: string | null = null,
  ) {
    const work = m.unpack(saved, logics)
    Object.assign(this, work ? { ...work, opened: m.unpackOpened(opened) } : { doc: m.blank(), logic: logics[0]!, defined: [] })
    this.commit()
    this.selected = this.doc.flatMap((r) => m.gaps(r.draft, r.id))[0] ?? this.doc.at(-1)!.id
  }

  /** The logic with the defined connectives, for all that is typed and all blocks. Everything else is unfolded. */
  language = $derived(language(this.logic, this.defined))

  #parser = (logic: Logic): Parse => (text, sort) =>
    sort === 'formula' ? this.syntax.parse(text, logic) : this.syntax.parseTerm(text, sort === 'var')

  get parse() {
    return this.#parser(this.language)
  }

  #formula = (draft: Draft) => m.formulaOf(draft, this.parse, this.defined)

  /** Axioms, premises, then the conclusion, or null while a slot is empty or unfinished. */
  formulas = $derived.by((): Formula[] | null => {
    const all = this.doc.map((r) => this.#formula(r.draft))
    return all.every((f) => f !== null) ? (all as Formula[]) : null
  })

  /** What keeps finished formulas from making sense together. */
  fault = $derived(this.formulas && fault(this.formulas))

  #used = (op: Draft['op'], doc = this.doc) =>
    doc.flatMap((r) => m.walk(r.draft, '')).flatMap(([, d]) => (d.op === op && d.name ? [[d.name, d.args?.length ?? 0] as const] : []))
      .sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))

  letters(op: keyof typeof LETTERS): string[] {
    return [...new Set([...LETTERS[op], ...this.#used(op).map(([name]) => name)])]
  }

  /** Names with their numbers of places. */
  get predicates(): [string, number][] {
    return [...new Map([...PREDICATES, ...this.#used('pred')])]
  }

  allowedIn(logic: Logic) {
    return m.allows(logic, this.doc)
  }

  /** Changes the logic; undo brings the old one back. */
  use(id: string) {
    this.#change({ logic: this.logics.find((l) => l.id === id)! })
  }

  get axioms() {
    return this.doc.filter((r) => r.axiom)
  }

  /** The finished ones, axioms first. */
  premises = $derived(
    this.doc.slice(0, -1).flatMap(({ id, draft, axiom = false }) => {
      const formula = this.#formula(draft)
      return formula ? [{ id, formula, axiom }] : []
    }),
  )

  /** Null while one is unfinished. */
  get finishedAxioms() {
    const all = this.premises.filter((p) => p.axiom)
    return all.length === this.axioms.length ? all.map(({ id, formula }, i) => ({ id, formula, label: this.axioms[i]!.label })) : null
  }

  /** An axiom that needs attention cannot be hidden. */
  get stuck() {
    return !this.finishedAxioms || (this.fault?.at ?? Infinity) < this.axioms.length
  }

  get open() {
    return this.unfolded || this.stuck
  }

  #inAxioms = () => this.axioms.some((r) => m.within(this.selected, r.id))

  fold() {
    this.unfolded = !this.unfolded
    if (!this.open && this.#inAxioms()) this.selected = this.doc.at(-1)!.id
  }

  nameAxiom(id: string, text: string) {
    const doc = this.doc.map((r) => {
      if (r.id !== id) return r
      const { [i18n.lang]: _, ...label } = r.label ?? {}
      return { ...r, label: text ? { ...label, [i18n.lang]: text } : label }
    })
    this.#change({ doc }, this.selected, `axiom ${id} ${i18n.lang}`)
  }

  /** Whether premises are unfinished, apart from empty ones, or do not make sense together. */
  unfinished = $derived(
    this.premises.length < this.doc.slice(0, -1).filter((r) => !m.isSlot(r.draft)).length || !!fault(this.premises.map((p) => p.formula)),
  )

  /** Null while unfinished, or when it does not make sense by itself or with the premises. */
  conclusion = $derived.by(() => {
    const conclusion = this.#formula(this.doc.at(-1)!.draft)
    const premises = this.premises.map((p) => p.formula)
    return conclusion && !fault([conclusion]) && fault([...premises, conclusion])?.at !== premises.length ? conclusion : null
  })

  get isNamed() {
    return KINDS.some((kind) => this.#used(kind).some(([symbol]) => wording(this.names, kind, symbol, i18n.lang).name))
  }

  /** Of a faulty conclusion only what the premises have too. */
  symbols = $derived.by(() => {
    const doc = this.conclusion || !this.#formula(this.doc.at(-1)!.draft) ? this.doc : this.doc.slice(0, -1)
    return KINDS.flatMap((kind) => [...new Map(this.#used(kind, doc))].map(([symbol, places]) => ({ kind, symbol, places })))
  })
  #known = $derived(new Set(this.symbols.map(({ kind, symbol }) => kind + symbol)))

  label = (kind: Kind, symbol: string) => (this.named && wording(this.names, kind, symbol, i18n.lang).name) || symbol

  /** Formulas with names, whole sentences in quotes. Only symbols in the argument: others may be stand-ins from a proof. */
  print = (formula: Formula): string => {
    const label = (kind: Kind, symbol: string) => (this.#known.has(kind + symbol) ? this.label(kind, symbol) : symbol)
    // after a change of logic the last answer may still be shown
    const logic = m.lacks(this.logic, formula) ? this.logics.find((l) => !m.lacks(l, formula))! : this.logic
    return this.syntax.print(this.named ? m.relabel(formula, label) : formula, logic)
  }

  rename(names: Names, typing = '') {
    this.#change({ names }, this.selected, typing && `name ${typing}`)
  }

  nameTheory(theory: string) {
    this.#change({ theory })
  }

  /** Says which saved item is open, within the present undo step. */
  setOpened(kind: keyof Opened, name: string) {
    this.opened = { ...this.opened, [kind]: name }
  }

  /** Takes over a theory's axioms and names. Symbols of the premises and conclusion keep the names they have. */
  adopt(theory: { name: string; logic: string; axioms: Formula[]; labels?: Label[]; names: Names } | null): boolean {
    const own = this.doc.filter((r) => !r.axiom)
    const doc = [...(theory?.axioms ?? []).map((f, i) => m.newRow(f, true, theory!.labels?.[i])), ...own]
    const names = { ...this.names }
    for (const kind of Object.keys(theory?.names ?? {}) as Kind[]) {
      const used = this.#used(kind, own).map(([symbol]) => symbol)
      const kept = Object.entries(names[kind] ?? {}).filter(([symbol]) => used.includes(symbol) || !Object.hasOwn(theory!.names[kind]!, symbol))
      names[kind] = { ...theory!.names[kind], ...Object.fromEntries(kept) }
    }
    const wanted = this.logics.find((l) => l.id === theory?.logic)
    const logic = wanted && m.allows(wanted, doc) ? wanted : this.logic
    if (!m.allows(logic, doc)) return false
    this.#change({ doc, names, logic, theory: theory?.name ?? '' }, m.nextGap(doc, doc.at(-1)!.id))
    this.unfolded = !!theory
    return true
  }

  /** Adds premises, in place of empty ones and of `old` ones, and a conclusion if there is one. */
  build(added: Formula[], conclusion?: Formula, old: string[] = []) {
    const filling = added.length || conclusion
    const last = this.doc.at(-1)!
    const kept = this.doc.slice(0, -1).filter((r) => !old.includes(r.id) && (r.axiom || !filling || !m.isSlot(r.draft)))
    const doc = [...kept, ...added.map((f) => m.newRow(f)), conclusion ? { ...last, draft: conclusion } : last]
    this.#change({ doc }, m.get(doc, this.selected) ? this.selected : last.id)
  }

  /** Makes a statement or its negation a premise, or neither of them. */
  assume(formula: Formula, value: boolean | null) {
    const print = (f: Formula) => this.syntax.print(f, this.logic)
    const either = [formula, m.not(formula)].map(print)
    const old = this.premises.filter((p) => !p.axiom && either.includes(print(p.formula)))
    this.build(value === null ? [] : [value ? formula : m.not(formula)], undefined, old.map((p) => p.id))
  }

  /** Reads a formula and unfolds its defined connectives. */
  read = (text: string): ParseResult => {
    const read = this.syntax.parse(text, this.language)
    if (!read.ok) return read
    return m.fits([read.formula], this.defined) ? { ok: true, formula: unfold(read.formula, this.defined) as Formula } : { ok: false, code: 'limit', at: 0 }
  }

  /** Reads what is to define a connective, in place of `old` if given. Connectives defined before are unfolded in it. */
  definition(text: string, arity: 1 | 2, old?: Definition): { ok: true; formula: Formula } | { ok: false; code: ParseCode | 'places'; char: string } {
    const others = this.defined.filter((d) => d !== old)
    const read = this.syntax.parse(text, language(this.logic, others))
    if (!read.ok) return { ok: false, code: read.code, char: String.fromCodePoint(text.codePointAt(read.at) ?? 32) }
    if (!m.fits([read.formula], others)) return { ok: false, code: 'limit', char: '' }
    const formula = unfold(read.formula, others) as Formula
    return defines(formula, arity) ? { ok: true, formula } : { ok: false, code: 'places', char: '' }
  }

  isFree = (symbol: string, old?: Definition) => usable(symbol) && !this.defined.some((d) => d !== old && d.symbol === symbol)

  isUsed = ({ symbol }: Definition) => this.#settled(this.doc).some((r) => m.walk(r.draft, '').some(([, d]) => d.op === symbol))

  /** Adds a connective or changes one: its blocks follow. False if that would exceed the limits. */
  define(next: Definition, old?: Definition): boolean {
    if (old && next.arity !== old.arity && this.isUsed(old)) return false
    const rename = (d: Draft): Draft => ({ ...d, ...(d.op === old?.symbol && { op: next.symbol as Draft['op'] }), ...(d.args && { args: d.args.map(rename) }) })
    const doc = this.#settled(this.doc).map((r) => ({ ...r, draft: rename(r.draft) }))
    this.#change({ doc, defined: old ? this.defined.map((d) => (d === old ? next : d)) : [...this.defined, next] })
    return !this.full
  }

  /** Removes a connective; its definition takes the place of its blocks. */
  undefine(old: Definition) {
    const doc = this.#settled(this.doc).map((r) => ({ ...r, draft: unfold(r.draft, [old]) }))
    this.#change({ doc, defined: this.defined.filter((d) => d !== old) }, m.get(doc, this.selected) ? this.selected : doc.at(-1)!.id)
  }

  get canUndo() {
    return this.#past.length > 0
  }

  get canRedo() {
    return this.#future.length > 0
  }

  problem(path: Path): { code: ParseCode; char: string } | null {
    const draft = m.get(this.doc, path)
    if (draft?.op !== 'text' || m.isSlot(draft)) return null
    const parsed = this.parse(draft.text!, m.sortAt(this.doc, path))
    if (parsed.ok) return null
    return { code: parsed.code, char: String.fromCodePoint(draft.text!.codePointAt(parsed.at) ?? 32) }
  }

  #settled = (doc: Doc, logic = this.language) => doc.map((r) => ({ ...r, draft: m.settle(r.draft, this.#parser(logic)) }))

  /** Every edit goes through here. A burst of `typing` in one field is one undo step. */
  #change(next: Partial<State>, select = this.selected, typing = '') {
    const { logic, names, defined, opened } = { ...this.#here, ...next }
    let doc = next.doc ?? this.doc
    // the name goes with the last axiom
    const theory = next.theory ?? (this.axioms.length && !doc.some((r) => r.axiom) ? '' : this.theory)
    if (typing !== select) doc = this.#settled(doc, language(logic, defined))
    if (!m.allows(logic, doc)) return
    this.full = !m.fits(doc.map((r) => r.draft), defined)
    if (this.full) return
    const moved = JSON.stringify(doc) !== JSON.stringify(this.doc)
    if (moved || logic !== this.logic || theory !== this.theory || defined !== this.defined || JSON.stringify(names) !== JSON.stringify(this.names)) {
      const burst = typing && this.#typing.path === typing && Date.now() < this.#typing.until
      if (!burst) {
        this.#past = [...this.#past, this.#here].slice(-HISTORY)
        this.#dropped = this.#future
      }
      this.#future = []
      // names must not make the argument look new: it would be evaluated again
      if (moved) this.doc = doc
      this.logic = logic
      this.defined = defined
      this.names = names
      this.theory = theory
      this.opened = opened
    }
    this.#typing = { path: typing, until: Date.now() + BURST }
    this.selected = select
    if (this.#inAxioms()) this.unfolded = true
  }

  /** Ends typing. Belongs to the undo step of the typing itself. */
  commit() {
    const { defined } = this
    const doc = this.#settled(this.doc)
    this.full = !m.fits(doc.map((r) => r.draft), defined)
    if (this.full) return
    this.doc = doc
    this.#typing.path = ''
    this.#operand = ''
    const last = this.#past.at(-1)
    if (last?.logic === this.logic && last.names === this.names && last.defined === defined && last.theory === this.theory && JSON.stringify(last.doc) === JSON.stringify(doc)) {
      this.#past = this.#past.slice(0, -1)
      this.#future = this.#dropped
    }
    this.flagged = this.problem(this.selected) ? this.selected : ''
  }

  type(path: Path, text: string) {
    if (text.length > LIMITS.chars) {
      this.full = true
      return
    }
    const sign = this.#operand && ['[]', '<>'].find((s) => text === this.#operand + s)
    if (sign) text = sign + this.#operand
    this.#change({ doc: m.set(this.doc, path, { op: 'text', text }) }, path, path)
    this.flagged = ['letter', 'first-order', 'modal'].includes(this.problem(path)?.code ?? '') ? path : ''
  }

  /** Reopens a block as text, or goes to its first gap if it has one. */
  edit(path: Path) {
    const formula = m.complete(m.get(this.doc, path)!, this.parse, m.sortAt(this.doc, path))
    if (!formula) {
      this.selected = m.nextGap(this.doc, path)
      return
    }
    this.type(path, this.syntax.print(formula, this.language))
    if (!this.full) this.#typing.until = Infinity
  }

  /** On a block, a letter or bracket starts a new formula and a connective continues the old one. */
  typeOver(path: Path, key: string) {
    if (/[\p{L}(∀∃]/u.test(key)) return this.type(path, key)
    if (m.sortAt(this.doc, path) !== 'formula') return
    const formula = m.complete(m.get(this.doc, path)!, this.parse) as Formula | null
    if (!formula) return
    const text = this.syntax.print(formula, this.language)
    const operand = parts(formula).length === 2 ? `(${text})` : text
    if (key === '[' || key === '<') this.#operand = operand
    this.type(path, /[¬~!]/.test(key) || this.language.connectives.some((c) => c.symbol === key && c.arity === 1) ? key + operand : operand + key)
  }

  /** Enter: on to the next gap, then the next row, then a new premise; an empty last premise ends the premises. */
  enter(path: Path) {
    this.commit()
    if (this.flagged || this.full) return
    const at = this.doc.findIndex((r) => m.within(path, r.id))
    const { id, draft, axiom = false } = this.doc[at]!
    const open = m.gaps(draft, id)
    const next = open[open.indexOf(path) + 1]
    const below = this.doc[at + 1]
    if (next) this.selected = next
    else if (!below) this.selected = path
    else if ((at < this.doc.length - 2 && !!below.axiom === axiom) || (open.length && !m.isSlot(draft))) this.selected = m.nextGap(this.doc, below.id)
    else if (open.length) this.#change({ doc: this.doc.toSpliced(at, 1) }, m.nextGap(this.doc, below.id))
    else this.add(m.slot, axiom)
  }

  /** Puts a palette block at the selection; unfinished typing gets its symbol as text instead. */
  insert(block: Draft, symbol: string) {
    const typed = m.get(this.doc, this.selected)
    if (!typed) return
    if (this.problem(this.selected)) return this.type(this.selected, typed.text + symbol)
    const settled = this.#settled(this.doc)
    const path = m.host(settled, this.selected, block)
    if (path === undefined) return
    const doc = m.set(settled, path, m.land(m.get(settled, path)!, block, 0))
    this.#change({ doc }, m.nextGap(doc, path))
  }

  drop({ block, from, over }: Drag) {
    let { doc } = this
    let at = from ?? this.selected
    if (!over) return
    if (over === 'out') {
      if (from) doc = m.set(doc, from, m.slot)
    } else if (over === 'new' || over === 'axiom') {
      const row = m.newRow(block, over === 'axiom')
      at = row.id
      doc = doc.toSpliced(row.axiom ? this.axioms.length : -1, 0, row)
    } else if ('path' in over) {
      at = over.path
      const target = m.get(doc, at)!
      doc = from ? m.move(doc, from, at, over.side) : m.set(doc, at, m.land(target, block, over.side))
    }
    this.#change({ doc }, m.nextGap(doc, at))
  }

  erase(path: Path) {
    const [doc, select] = m.erase(this.doc, path)
    this.#change({ doc }, select)
  }

  /** A new last premise or axiom. */
  add(draft = m.slot, axiom = false) {
    const row = m.newRow(draft, axiom)
    this.#change({ doc: this.doc.toSpliced(axiom ? this.axioms.length : -1, 0, row) }, row.id)
  }

  /** By keyboard: stays where typing is unfinished. */
  addBy() {
    this.commit()
    if (!this.flagged && !this.full) this.add()
  }

  duplicate(id: string) {
    const at = this.doc.findIndex((r) => r.id === id)
    const { draft, axiom, label } = this.doc[at]!
    const row = m.newRow(draft, axiom, label)
    this.#change({ doc: this.doc.toSpliced(at + 1, 0, row) }, row.id)
  }

  remove(id: string) {
    const at = this.doc.findIndex((r) => r.id === id)
    const doc = this.doc.toSpliced(at, 1)
    this.#change({ doc }, m.within(this.selected, id) ? doc[Math.min(at, doc.length - 1)]!.id : this.selected)
  }

  /** The nearest place for a row among its like: axioms stay above premises. Places count the rows above. */
  placeFor(id: string, to: number) {
    const count = this.axioms.length
    const [first, last] = this.doc.find((r) => r.id === id)!.axiom ? [0, count] : [count, this.doc.length - 1]
    return Math.max(first, Math.min(to, last))
  }

  moveRow(id: string, to: number) {
    const at = this.doc.findIndex((r) => r.id === id)
    if (at === this.doc.length - 1) return
    to = this.placeFor(id, to)
    const row = this.doc[at]!
    this.#change({ doc: this.doc.toSpliced(at, 1).toSpliced(to > at ? to - 1 : to, 0, row) }, m.within(this.selected, id) ? this.selected : id)
  }

  get isBlank() {
    return this.doc.length === 1 && m.isSlot(this.doc[0]!.draft) && !Object.keys(this.names).length && !this.defined.length
  }

  load(saved: string): boolean {
    const loaded = m.unpack(saved, this.logics)
    if (!loaded) return false
    const doc = this.#settled(loaded.doc, language(loaded.logic, loaded.defined))
    this.#change({ ...loaded, doc, opened: m.closed }, doc.flatMap((r) => m.gaps(r.draft, r.id))[0] ?? doc.at(-1)!.id)
    if (!this.full) this.started++
    return !this.full
  }

  clear() {
    const doc = m.blank()
    this.#change({ doc, names: {}, defined: [], theory: '', opened: m.closed }, doc[0]!.id)
    this.started++
  }

  undo() {
    this.#travel(this.#past.at(-1), -1)
  }

  redo() {
    this.#travel(this.#future.at(-1), 1)
  }

  get #here(): Snapshot {
    const { doc, logic, names, defined, theory, opened, selected } = this
    return { doc, logic, names, defined, theory, opened, selected }
  }

  #travel(to: Snapshot | undefined, direction: 1 | -1) {
    if (!to) return
    const here = this.#here
    if (direction < 0) {
      this.#past = this.#past.slice(0, -1)
      this.#future = [...this.#future, here]
    } else {
      this.#future = this.#future.slice(0, -1)
      this.#past = [...this.#past, here]
    }
    this.#dropped = this.#future
    if (to.doc !== this.doc) this.doc = to.doc
    this.logic = to.logic
    this.defined = to.defined
    this.names = to.names
    this.theory = to.theory
    this.opened = to.opened
    this.selected = to.selected
    if (this.#inAxioms()) this.unfolded = true
    this.#typing.path = ''
    this.full = false
  }

  get #shown() {
    return this.open ? this.doc : this.doc.filter((r) => !r.axiom)
  }

  /** Arrow keys: through all blocks and slots in reading order. */
  step(by: 1 | -1) {
    const all = this.#shown.flatMap((r) => m.walk(r.draft, r.id).map(([p]) => p))
    this.selected = all[all.indexOf(this.selected) + by] ?? this.selected
  }

  stepRow(by: 1 | -1) {
    const rows = this.#shown
    this.selected = rows[rows.findIndex((r) => m.within(this.selected, r.id)) + by]?.id ?? this.selected
  }

  focusNow() {
    const el = document.querySelector<HTMLElement>(`[data-path="${this.selected}"]`)
    el?.focus()
    if (el instanceof HTMLInputElement) el.setSelectionRange(el.value.length, el.value.length)
  }

  /** Moves DOM focus to the selection once it is rendered. */
  focus() {
    void tick().then(() => this.focusNow())
  }
}
