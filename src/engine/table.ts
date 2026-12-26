import { parts, type ConnectiveOp, type Formula, type Logic, type TruthValue } from '../contract'

/** Truth functions on 32 rows at a time. */
export const bits = {
  top: () => -1,
  bottom: () => 0,
  not: (a: number) => ~a,
  and: (a: number, b: number) => a & b,
  or: (a: number, b: number) => a | b,
  imp: (a: number, b: number) => ~a | b,
  iff: (a: number, b: number) => ~(a ^ b),
}

const PATTERNS = [0x55555555, 0x33333333, 0x0f0f0f0f, 0x00ff00ff, 0x0000ffff]

/** The complete truth table of `nodes` (operands before what uses them), in the usual order: all true first. */
export function truthTable(nodes: Formula[], atoms: string[]) {
  const place = new Map(nodes.map((f, i) => [f, i]))
  const steps = nodes.map((f) => ({
    bit: f.op === 'atom' ? atoms.length - 1 - atoms.indexOf(f.name) : -1,
    apply: f.op === 'atom' ? bits.top : (bits[f.op as ConnectiveOp] as (a: number, b: number) => number),
    a: place.get(parts(f)[0]!) ?? 0,
    b: place.get(parts(f).at(-1)!) ?? 0,
  }))
  const values = new Int32Array(nodes.length)
  const fill = (word: number) => {
    for (let i = 0; i < steps.length; i++) {
      const { bit, apply, a, b } = steps[i]!
      values[i] = bit < 0 ? apply(values[a]!, values[b]!) : bit < 5 ? PATTERNS[bit]! : (word >> (bit - 5)) & 1 ? 0 : -1
    }
  }
  const rows = 2 ** atoms.length
  const used = rows < 32 ? 2 ** rows - 1 : -1

  return {
    /** The first row where all of `truths` hold and `falsity` does not; null if there is none. */
    find(truths: Formula[], falsity: Formula | undefined, deadline: number): number | null | undefined {
      const all = truths.map((f) => place.get(f)!)
      const none = falsity && place.get(falsity)!
      for (let word = 0; word * 32 < rows; word++) {
        if (word % 256 === 0 && performance.now() > deadline) return undefined
        fill(word)
        let hit = none === undefined ? used : used & ~values[none]!
        for (const i of all) hit &= values[i]!
        if (hit) return word * 32 + 31 - Math.clz32(hit & -hit)
      }
      return null
    },
    value: (row: number, atom: number) => !((row >> (atoms.length - 1 - atom)) & 1),
    column(f: Formula): string {
      const i = place.get(f)!
      let text = ''
      for (let row = 0; row < rows; row++) {
        if (row % 32 === 0) fill(row / 32)
        text += (values[i]! >>> (row % 32)) & 1 ? 'T' : 'F'
      }
      return text
    },
  }
}

type Kleene = (a: number, notA: number, b: number, notB: number) => number
/** Where a formula is true, from where its parts are true and where they are false. */
const kleene: Record<ConnectiveOp, Kleene> = {
  top: () => -1,
  bottom: () => 0,
  not: (_, notA) => notA,
  and: (a, _, b) => a & b,
  or: (a, _, b) => a | b,
  imp: (_, notA, b) => notA | b,
  iff: (a, notA, b, notB) => (notA | b) & (notB | a),
}

/** The same with a third truth value, between true and false (strong Kleene tables). */
export function threeValuedTable(nodes: Formula[], atoms: string[], middle: NonNullable<Logic['middle']>) {
  const rows = 3 ** atoms.length
  const words = Math.ceil(rows / 32)
  const digit = (row: number, atom: number) => Math.floor(row / 3 ** (atoms.length - 1 - atom)) % 3
  /** Per formula: where it is only true, and where it is not only false. */
  const columns = new Map<Formula, [Int32Array, Int32Array]>()
  for (const f of nodes) {
    const [low, high] = [new Int32Array(words), new Int32Array(words)]
    columns.set(f, [low, high])
    if (f.op === 'atom') {
      const atom = atoms.indexOf(f.name)
      for (let row = 0; row < rows; row++) {
        const value = digit(row, atom)
        if (value < 1) low[row >> 5]! |= 1 << (row & 31)
        if (value < 2) high[row >> 5]! |= 1 << (row & 31)
      }
      continue
    }
    const apply = kleene[f.op as ConnectiveOp]
    const [a, b] = [columns.get(parts(f)[0]!) ?? [low, high], columns.get(parts(f).at(-1)!) ?? [low, high]]
    for (let i = 0; i < words; i++) {
      const [lowA, highA, lowB, highB] = [a[0][i]!, a[1][i]!, b[0][i]!, b[1][i]!]
      low[i] = apply(lowA, ~highA, lowB, ~highB)
      high[i] = apply(highA, ~lowA, highB, ~lowB)
    }
  }
  const holds = (f: Formula) => columns.get(f)![middle === 'both' ? 1 : 0]
  const at = (column: Int32Array, row: number) => (column[row >> 5]! >>> (row & 31)) & 1

  return {
    find(truths: Formula[], falsity: Formula | undefined): number | null {
      const all = truths.map(holds)
      const none = falsity && holds(falsity)
      for (let i = 0; i < words; i++) {
        let hit = i < words - 1 || rows % 32 === 0 ? -1 : 2 ** (rows % 32) - 1
        if (none) hit &= ~none[i]!
        for (const column of all) hit &= column[i]!
        if (hit) return i * 32 + 31 - Math.clz32(hit & -hit)
      }
      return null
    },
    value: (row: number, atom: number): TruthValue => [true, middle, false][digit(row, atom)]!,
    column(f: Formula): string {
      const [low, high] = columns.get(f)!
      return Array.from({ length: rows }, (_, row) => (at(low, row) ? 'T' : !at(high, row) ? 'F' : middle === 'both' ? 'B' : 'N')).join('')
    },
  }
}
