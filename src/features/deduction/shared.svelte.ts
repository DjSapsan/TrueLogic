import type { Formula } from '../../contract'
import { fits, type Line, type OwnRule } from './check'
import { align, remove } from './edit'
import { about, keep, read, related, rules, type Argument, type StoredRule } from './store'

/** Statements and connectives only. */
export const schematic = ({ premises, conclusion }: OwnRule) => [...premises, conclusion].every((f: Formula) => fits(f) && !JSON.stringify(f).match(/"op":"(pred|eq|forall|exists)"/))

const usable = (rules: StoredRule[]) => [...new Map(rules.filter(schematic).map((r) => [r.name, r])).values()]

/** The proof being made; it outlives the panel, which closes when another tab is opened. */
class Shared {
  lines = $state.raw<Line[]>([])
  /** How many subproofs are open after the last line. */
  depth = $state(0)
  rules = $state.raw(usable(rules.read()))
  /** Something could not be stored. */
  failed = $state(false)
  #past = $state.raw<{ lines: Line[]; depth: number }[]>([])
  #argument: Argument | undefined

  /** Shows the proof of an argument: the one kept for it, or one that only an edit lies between. */
  open(argument: Argument) {
    const old = this.#argument
    this.#argument = argument
    if (old && about(old) === about(argument)) {
      this.lines = align(this.lines, argument.premises)
      return
    }
    const all = read()
    const kept = all.find((p) => about(p) === about(argument))
    const lines = kept?.lines ?? (old && related(old, argument) ? this.lines : (all.find((p) => related(p, argument))?.lines ?? []))
    if (lines !== this.lines) {
      this.#past = []
      this.depth = lines.at(-1)?.depth ?? 0
    }
    this.lines = align(lines, argument.premises)
  }

  #set(lines: Line[], depth = lines.at(-1)?.depth ?? 0) {
    this.#past = [...this.#past, { lines: this.lines, depth: this.depth }]
    this.#put(lines, depth)
  }
  #put(lines: Line[], depth: number) {
    this.lines = align(lines, this.#argument!.premises)
    this.depth = depth
    this.failed = !keep({ ...this.#argument!, lines: this.lines })
  }

  add(line: Line) {
    this.#set([...this.lines, line])
  }
  end() {
    this.#past = [...this.#past, { lines: this.lines, depth: this.depth }]
    this.depth--
  }
  remove(at: number) {
    const lines = remove(this.lines, at)
    this.#set(lines, Math.min(this.depth, lines.at(-1)?.depth ?? 0))
  }
  clear() {
    this.#set([])
  }
  get canUndo() {
    return this.#past.length > 0 || this.lines.some((l) => l.rule !== 'premise')
  }
  undo() {
    const last = this.#past.at(-1)
    this.#past = this.#past.slice(0, -1)
    if (last) this.#put(last.lines, last.depth)
    else this.#put(this.lines.slice(0, -1), this.lines.at(-2)?.depth ?? 0)
  }

  #change(how: (items: StoredRule[]) => StoredRule[]) {
    const next = rules.update(how)
    this.failed = !next
    if (next) this.rules = usable(next)
  }
  keepRule(rule: OwnRule) {
    this.#change((all) => rules.put(all, { ...rule, at: Date.now() }))
  }
  dropRule(name: string) {
    this.#change((all) => all.filter((r) => r.name !== name))
  }
}

export const shared = new Shared()
