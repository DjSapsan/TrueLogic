import type { Formula, Logic, Term } from '../contract'

const p: Formula = { op: 'atom', name: 'p' }
const notP: Formula = { op: 'not', args: [p] }
const x: Term = { op: 'var', name: 'x' }

const connectives: Logic['connectives'] = [
  { op: 'not', arity: 1, symbol: '¬', precedence: 5 },
  { op: 'and', arity: 2, symbol: '∧', precedence: 4 },
  { op: 'or', arity: 2, symbol: '∨', precedence: 3 },
  { op: 'imp', arity: 2, symbol: '→', precedence: 2 },
  { op: 'iff', arity: 2, symbol: '↔', precedence: 1 },
  { op: 'top', arity: 0, symbol: '⊤', precedence: 6 },
  { op: 'bottom', arity: 0, symbol: '⊥', precedence: 6 },
]
const laws: Formula[] = [
  { op: 'imp', args: [p, p] },
  { op: 'not', args: [{ op: 'and', args: [p, notP] }] },
  { op: 'or', args: [p, notP] },
]

const reflexivity: Formula = { op: 'forall', args: [x, { op: 'eq', args: [x, x] }] }
const firstOrder: Logic['firstOrder'] = {
  quantifiers: [
    { op: 'forall', symbol: '∀', precedence: 5 },
    { op: 'exists', symbol: '∃', precedence: 5 },
  ],
  identity: '=',
}
const box = (f: Formula): Formula => ({ op: 'box', args: [f] })
const diamond = (f: Formula): Formula => ({ op: 'diamond', args: [f] })
const imp = (a: Formula, b: Formula): Formula => ({ op: 'imp', args: [a, b] })
const q: Formula = { op: 'atom', name: 'q' }
const modal: Logic['connectives'] = [
  ...connectives.slice(0, 5),
  { op: 'box', arity: 1, symbol: '□', precedence: 5 },
  { op: 'diamond', arity: 1, symbol: '◇', precedence: 5 },
  ...connectives.slice(5),
]
const K = imp(box(imp(p, q)), imp(box(p), box(q)))
const T = imp(box(p), p)

export const logics: Logic[] = [
  { id: 'classical-propositional', connectives, laws },
  { id: 'classical-first-order', connectives, laws: [...laws, reflexivity], firstOrder },
  { id: 'k3-propositional', connectives, laws: [], middle: 'neither' },
  { id: 'k3-first-order', connectives, laws: [reflexivity], middle: 'neither', firstOrder },
  { id: 'lp-propositional', connectives, laws, middle: 'both' },
  { id: 'lp-first-order', connectives, laws: [...laws, reflexivity], middle: 'both', firstOrder },
  { id: 'modal-k', connectives: modal, laws: [...laws, K], frame: 'k' },
  { id: 'modal-t', connectives: modal, laws: [...laws, K, T], frame: 't' },
  { id: 'modal-s4', connectives: modal, laws: [...laws, K, T, imp(box(p), box(box(p)))], frame: 's4' },
  { id: 'modal-s5', connectives: modal, laws: [...laws, K, T, imp(diamond(p), box(diamond(p)))], frame: 's5' },
  { id: 'intuitionistic-propositional', connectives, laws: laws.slice(0, 2), frame: 'intuitionistic' },
]
