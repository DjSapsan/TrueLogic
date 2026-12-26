import { matches, type ConnectiveOp, type Formula, type Logic, type Schema } from '../contract'
import type { Draft } from './model'

/** A connective made by the user: an abbreviation. A block with its symbol as `op` stands for `formula`. */
export interface Definition {
  symbol: string
  name?: string
  arity: 1 | 2
  /** Of `p` (and `q`), which stand for the operands. Built-in connectives only, so definitions cannot go in circles. */
  formula: Formula
}

export const PLACES = ['p', 'q']
export const MOST = 20
const RESERVED = '¬∧∨→↔⊤⊥∀∃□◇∴⊢=≠~!&|<>-()[]{},.:;…?"\'`“”«»\u2800\ufffc\ufffd'

export const usable = (symbol: string) => /^[\p{S}\p{P}]$/u.test(symbol) && !RESERVED.includes(symbol)

/** The logic with the defined connectives. Next to another connective with two places they always need brackets. */
export const language = (logic: Logic, defined: Definition[]): Logic => ({
  ...logic,
  connectives: [
    ...logic.connectives,
    ...defined.map(({ symbol, arity }) => ({
      op: symbol as ConnectiveOp,
      arity,
      symbol,
      precedence: arity === 1 ? logic.connectives.find((c) => c.op === 'not')!.precedence : 0,
    })),
  ],
})

/** Puts the definitions in place of the defined connectives. Check with `fits` first: the result can be huge. */
export function unfold(d: Draft, defined: Definition[]): Draft {
  if (!d.args || !defined.length) return d
  const args = d.args.map((a) => unfold(a, defined))
  const definition = defined.find((c) => c.symbol === d.op)
  if (!definition) return { ...d, args }
  const put = (f: Draft): Draft => (f.op === 'atom' ? args[PLACES.indexOf(f.name!)]! : f.args ? { ...f, args: f.args.map(put) } : f)
  return put(definition.formula)
}

/** Whether a formula can define a connective with so many places. */
export function defines(formula: Draft, arity: number): boolean {
  if (formula.op === 'atom') return PLACES.slice(0, arity).includes(formula.name!)
  return ['top', 'bottom', 'not', 'and', 'or', 'imp', 'iff'].includes(formula.op) && (formula.args ?? []).every((a) => defines(a, arity))
}

const operands = (op: string[], count: number): Schema => ({
  type: 'object',
  required: ['op', 'args'],
  additionalProperties: false,
  properties: { op: { enum: op }, args: { type: 'array', minItems: count, maxItems: count, items: { $ref: '#/$defs/formula' } } },
})
const stored: Schema = {
  type: 'array',
  maxItems: MOST,
  items: {
    type: 'object',
    required: ['symbol', 'arity', 'formula'],
    additionalProperties: false,
    properties: {
      symbol: { type: 'string', maxLength: 2 },
      name: { type: 'string', maxLength: 100 },
      arity: { enum: [1, 2] },
      formula: { $ref: '#/$defs/formula' },
    },
  },
  $defs: {
    formula: {
      oneOf: [
        { type: 'object', required: ['op', 'name'], additionalProperties: false, properties: { op: { enum: ['atom'] }, name: { enum: PLACES } } },
        { type: 'object', required: ['op'], additionalProperties: false, properties: { op: { enum: ['top', 'bottom'] } } },
        operands(['not'], 1),
        operands(['and', 'or', 'imp', 'iff'], 2),
      ],
    },
  },
}

/** Stored definitions are untrusted. */
export const areDefinitions = (data: unknown): data is Definition[] =>
  matches(stored, data) &&
  (data as Definition[]).every(({ symbol, arity, formula }, i, all) => usable(symbol) && defines(formula, arity) && all.findIndex((d) => d.symbol === symbol) === i)

/** Blocks of the defined connectives, as they are stored. */
export const blocks = (defined: Definition[]): Schema[] => defined.map(({ symbol, arity }) => operands([symbol], arity))
