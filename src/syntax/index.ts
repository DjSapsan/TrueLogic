import {
  LIMITS,
  parts,
  type ConnectiveOp,
  type Formula,
  type Logic,
  type ModalOp,
  type Op,
  type ParseCode,
  type ParseResult,
  type QuantifierOp,
  type Syntax,
  type Term,
} from '../contract'

type Connective = { op: ConnectiveOp | ModalOp | QuantifierOp; arity: 0 | 1 | 2; symbol: string; precedence: number }

const ascii: Partial<Record<ConnectiveOp | ModalOp, string[]>> = { not: ['~', '!'], and: ['&'], or: ['|'], imp: ['->'], iff: ['<->'], box: ['[]'], diamond: ['<>'] }
const words: Record<QuantifierOp, string> = { forall: 'forall', exists: 'exists' }

/** The operand at which a connective may repeat without brackets. */
const repeats: Partial<Record<Op, number>> = { not: 0, and: 0, or: 0, imp: 1 }

const quantifiers = (logic: Logic): Connective[] =>
  (logic.firstOrder?.quantifiers ?? []).map((q) => ({ ...q, arity: 1 }))
const find = (logic: Logic, op: Op): Connective | undefined =>
  logic.connectives.find((c) => c.op === op) ?? quantifiers(logic).find((q) => q.op === op)

const termAt = (text: string): Term | undefined => {
  const name = /^[a-z][0-9]*/.exec(text)?.[0]
  return name === undefined ? undefined : { op: name >= 'v' ? 'var' : 'const', name }
}

const brackets: Syntax['brackets'] = (parent, index, child, logic) => {
  const outer = find(logic, parent)
  const inner = find(logic, child)
  if (!inner?.arity || !outer || (inner.arity === 1 && outer.arity === 1)) return false
  // defined connectives rank nowhere among the others
  if (inner.arity === 2 && outer.arity === 2 && !(inner.precedence && outer.precedence)) return true
  if (inner.precedence !== outer.precedence) return inner.precedence < outer.precedence
  return child !== parent || repeats[parent] !== index
}

const print: Syntax['print'] = (formula, logic) => {
  if (formula.op === 'atom' || formula.op === 'var' || formula.op === 'const') return formula.name
  if (formula.op === 'pred') return `${formula.name}(${formula.args.map((a) => a.name).join(', ')})`
  if (formula.op === 'eq') return formula.args.map((a) => a.name).join(` ${logic.firstOrder!.identity} `)
  const { symbol } = find(logic, formula.op)!
  if (formula.op === 'forall' || formula.op === 'exists') {
    const [variable, body] = formula.args
    const text = print(body, logic)
    return `${symbol}${variable.name} ${brackets(formula.op, 1, body.op, logic) ? `(${text})` : text}`
  }
  if (!('args' in formula)) return symbol
  const [a, b] = parts(formula).map((arg, i) => {
    const text = print(arg, logic)
    return brackets(formula.op, i, arg.op, logic) ? `(${text})` : text
  })
  return b === undefined ? symbol + a : `${a} ${symbol} ${b}`
}

const unmatchedBrackets = (text: string) => {
  const open: number[] = []
  const close: number[] = []
  for (const { 0: char, index } of text.matchAll(/[()]/g)) {
    if (char === '(') open.push(index)
    else if (open.pop() === undefined) close.push(index)
  }
  return new Set([...open, ...close])
}

/** Operator precedence parsing with explicit stacks; `brackets` alone decides what may stand without them. */
const parse: Syntax['parse'] = (text, logic) => {
  const fail = (code: ParseCode, at: number): ParseResult => ({ ok: false, code, at })
  const unmatched = unmatchedBrackets(text)
  const spellings = logic.connectives.flatMap((connective) =>
    [connective.symbol, ...(ascii[connective.op] ?? [])].map((symbol) => ({ symbol, connective: connective as Connective })),
  )
  for (const connective of quantifiers(logic)) {
    spellings.push({ symbol: connective.symbol, connective }, { symbol: words[connective.op as QuantifierOp], connective })
  }

  const operands: { formula: Formula; depth: number }[] = []
  const pending: { connective?: Connective; variable?: Term; at: number }[] = [] // no connective: an open bracket
  let wanted = true // a formula must come next
  let tooDeep: number | undefined

  const reduce = () => {
    const { connective, variable, at } = pending.pop()!
    const args = operands.splice(-connective!.arity)
    const depth = Math.max(...args.map((a) => a.depth)) + 1
    if (depth > LIMITS.depth) tooDeep ??= at
    operands.push({ formula: { op: connective!.op, args: [...(variable ? [variable] : []), ...args.map((a) => a.formula)] } as Formula, depth })
  }

  for (let next = 0; next < Math.min(text.length, LIMITS.chars); ) {
    const at = next
    const char = String.fromCodePoint(text.codePointAt(at)!)
    const { symbol, connective } = spellings.find((s) => text.startsWith(s.symbol, at)) ?? {}
    const atom = connective ? undefined : /^[a-z][0-9]*/.exec(text.slice(at))?.[0]
    next += (atom ?? symbol ?? char).length

    if (/\s/.test(char)) continue
    if (unmatched.has(at)) return fail('bracket', at)
    if (!logic.firstOrder && /[A-Z∀∃]/.test(char)) return fail('first-order', at)
    if (!connective && /^(□|◇|\[\]|<>)/.test(text.slice(at))) return fail('modal', at)
    const predicate = /^[A-Z][0-9]*/.exec(text.slice(at))?.[0]
    const identity = atom && logic.firstOrder ? /^\s*(=|≠|!=)\s*/.exec(text.slice(next)) : undefined
    if (predicate || identity) {
      if (!wanted) return fail('unexpected', at)
      let formula: Formula
      if (predicate) {
        next = at + predicate.length
        const listed = text[next] === '('
        if (listed && unmatched.has(next)) return fail('bracket', next)
        if (listed) next++
        const args: Term[] = []
        for (let more = true; more; ) {
          if (listed) next += /^\s*/.exec(text.slice(next))![0].length
          const term = termAt(text.slice(next))
          if (!term) return fail(/^[^\P{L}a-z]/u.test(text.slice(next)) ? 'letter' : 'term', next)
          args.push(term)
          next += term.name.length
          if (listed) {
            const [gap, mark] = /^\s*([,)]?)/.exec(text.slice(next)) as unknown as [string, string]
            if (!mark) return fail('unexpected', next + gap.length)
            next += gap.length
            more = mark === ','
          } else more = /^[a-z]/.test(text.slice(next))
        }
        if (args.length > 9) return fail('limit', at)
        formula = { op: 'pred', name: predicate, args }
      } else {
        next += identity![0].length
        const term = termAt(text.slice(next))
        if (!term) return fail(/^[^\P{L}a-z]/u.test(text.slice(next)) ? 'letter' : 'term', next)
        next += term.name.length
        formula = { op: 'eq', args: [termAt(atom!)!, term] }
        if (identity![1] !== '=') formula = { op: 'not', args: [formula] }
      }
      operands.push({ formula, depth: 1 })
      wanted = false
      continue
    }
    const follows = char === ')' || connective?.arity === 2
    if (!follows && !atom && !connective && char !== '(') return fail(/\p{L}/u.test(char) ? 'letter' : 'unexpected', at)
    if (follows === wanted) return fail(wanted ? 'operand' : 'unexpected', at)

    if (atom || connective?.arity === 0) {
      operands.push({ formula: (atom ? { op: 'atom', name: atom } : { op: connective!.op }) as Formula, depth: 1 })
      wanted = false
    } else if (char === ')') {
      while (pending.at(-1)!.connective) reduce()
      pending.pop()
    } else {
      if (connective?.arity === 2) {
        for (let left; (left = pending.at(-1)?.connective); reduce()) {
          if (!brackets(connective.op, 0, left.op, logic)) continue
          if (brackets(left.op, left.arity - 1, connective.op, logic)) return fail('chain', at)
          break
        }
      }
      let variable: Term | undefined
      if (connective && quantifiers(logic).some((q) => q.op === connective.op)) {
        next += /^\s*/.exec(text.slice(next))![0].length
        variable = termAt(text.slice(next))
        if (variable?.op !== 'var') return fail('variable', next)
        next += variable.name.length
      }
      pending.push({ connective, variable, at })
      wanted = true
    }
  }

  if (text.length > LIMITS.chars) return fail('limit', LIMITS.chars)
  if (wanted) return fail('operand', text.length)
  while (pending.length) reduce()
  return tooDeep === undefined ? { ok: true, formula: operands[0]!.formula } : fail('limit', tooDeep)
}

const parseTerm: Syntax['parseTerm'] = (text, variable) => {
  const start = text.length - text.trimStart().length
  const term = termAt(text.slice(start))
  if (!term) return { ok: false, code: /^\p{L}/u.test(text.slice(start)) ? 'letter' : 'term', at: start }
  const end = start + term.name.length
  if (text.slice(end).trim()) return { ok: false, code: 'unexpected', at: text.length - text.slice(end).trimStart().length }
  return variable && term.op !== 'var' ? { ok: false, code: 'variable', at: start } : { ok: true, formula: term }
}

export const syntax: Syntax = { parse, parseTerm, print, brackets }
