import type { Kind, Label, Names } from './names'

export * from './formula'
export * from './names'
export * from './validate'

/** The letter tells which: a–u name a thing, v–z are variables. */
export type Term = { op: 'const' | 'var'; name: string }

export type Formula =
  | { op: 'atom'; name: string }
  | { op: 'top' | 'bottom' }
  | { op: 'not'; args: [Formula] }
  | { op: 'and' | 'or' | 'imp' | 'iff'; args: [Formula, Formula] }
  | { op: 'box' | 'diamond'; args: [Formula] }
  | { op: 'pred'; name: string; args: Term[] }
  | { op: 'eq'; args: [Term, Term] }
  | { op: 'forall' | 'exists'; args: [variable: Term, body: Formula] }

export type Op = Formula['op']
export type QuantifierOp = 'forall' | 'exists'
export type ModalOp = 'box' | 'diamond'
/** The truth-functional ones. */
export type ConnectiveOp = Exclude<Op, 'atom' | 'pred' | 'eq' | QuantifierOp | ModalOp>

export interface Request {
  v: 1
  id: string
  logic: string
  premises: { id: string; formula: Formula }[]
  conclusion: Formula
}

/** `neither` true nor false, or `both`: only in logics that allow for it. */
export type TruthValue = boolean | 'neither' | 'both'

export type Status = 'valid' | 'invalid' | 'unknown' | 'error'
export type LimitCode = 'limit-nodes' | 'limit-atoms' | 'limit-time'
/** The premises contradict each other, or that could not be checked in time. */
export type WarningCode =
  | 'inconsistent-premises'
  | 'consistency-unknown'
  | 'tautological-conclusion'
  | 'needless-premises'
  | 'existential-import' // would follow if “all A are B” implied that there are A
  | 'random-search' // the countermodel comes from trying out random cases
  | 'classically-valid' // follows if every statement is either true or false
  | FallacyCode
export type FallacyCode = 'affirming-consequent' | 'denying-antecedent' | 'affirming-disjunct'
export type ErrorCode = 'bad-request' | 'unknown-logic' | 'internal'

export interface Response {
  v: 1
  id: string
  status: Status
  countermodel?: Record<string, TruthValue>
  /** First-order part of the countermodel. Things are named by letters the argument does not use. */
  structure?: {
    domain: string[]
    constants: Record<string, string>
    /** What each predicate is true of. */
    predicates: Record<string, string[][]>
    /** What each predicate is neither true nor false of, or both. */
    middle?: { value: 'neither' | 'both'; predicates: Record<string, string[][]> }
  }
  /**
   * The countermodel of a logic with a `frame`: which world sees which (by index, all pairs), and the atoms true at
   * each. The premises are true and the conclusion is not at the first one. Named by letters the argument does not use.
   */
  worlds?: { frame: NonNullable<Logic['frame']>; names: string[]; access: number[][]; facts: string[][] }
  /**
   * What the premises say about up to three one-place predicates. A region is a bit mask: bit i set means inside
   * predicate i. `some`: something is in at least one of these regions. `constants`: where each may be.
   */
  venn?: { predicates: string[]; empty: number[]; some: number[][]; constants: Record<string, number[]> }
  /** An `unknown` status always carries the LimitCode that caused it. */
  warnings: (LimitCode | WarningCode)[]
  /** With `inconsistent-premises`: ids of premises that cannot all be true; minimal unless time ran out. */
  conflict?: string[]
  /** With `needless-premises`: ids of premises the conclusion follows without. */
  needless?: string[]
  /** For few atoms: atoms, premises, conclusion; per row T, F, N (neither) or B (both). */
  table?: { heads: Formula[]; columns: string[] }
  proof?: Proof
  error?: ErrorCode
}

/**
 * Why the verdict holds. The root rule tells the kind: `countermodel` (values of all parts), `assumption`
 * (tableau: children are branches), `omitted` (too long), otherwise a derivation (children are what the
 * formula follows from; a `premise` names its id in `from`).
 */
export interface Proof {
  rule: string
  formulas: Formula[]
  /** Line numbers of `formulas`, which `from` refers to. */
  ids?: string[]
  /** Which of `formulas` are true and which are not true; absent if that is the same as false. */
  signs?: boolean[]
  /** At which world each of `formulas` stands. */
  worlds?: string[]
  from: string[]
  closed: boolean
  children: Proof[]
}

export interface Logic {
  id: string
  /** Higher precedence binds tighter. */
  connectives: { op: ConnectiveOp | ModalOp; arity: 0 | 1 | 2; symbol: string; precedence: number }[]
  laws: Formula[]
  /** The third truth value, if there is one. `both` counts as true, `neither` does not. */
  middle?: 'neither' | 'both'
  /** Truth depends on possible worlds: any; each sees itself; sight also passes on; all see all. */
  frame?: 'k' | 't' | 's4' | 's5' | 'intuitionistic'
  /** Present if the logic has predicates, terms, identity and quantifiers. */
  firstOrder?: { quantifiers: { op: QuantifierOp; symbol: string; precedence: number }[]; identity: string }
}

export const LIMITS = {
  /** Connectives and atoms in a whole argument. */
  nodes: 1000,
  /** Distinct atoms in a whole argument. */
  atoms: 500,
  /** Nesting levels of one formula; an atom is 1. */
  depth: 50,
  /** Characters of one typed formula. */
  chars: 1000,
  /** Characters of a saved argument, library or file. */
  saved: 5_000_000,
  /** One evaluation. */
  ms: 2000,
  /** Atoms up to which a complete truth table decides. */
  exact: 20,
  /** Atoms up to which the table itself is returned. */
  table: 10,
  /** The same two with a third truth value. */
  exact3: 10,
  table3: 6,
  /** Steps of a proof worth showing. */
  steps: 500,
  /** Things in a countermodel, unless a larger bound decides the question. */
  things: 8,
}

export interface ResultProps {
  request: Request
  response: Response
  names: Names
  /** With names or symbols, as chosen. */
  print(formula: Formula): string
  label(kind: Kind, symbol: string): string
  /** Ids of the axioms, which come first among the premises. */
  axioms: string[]
  /** What the premises and axioms are called, by id. */
  rows: Record<string, string>
}

/** What a feature adds below the verdict; its name is the text `view.<id>`. */
export interface ResultView {
  kind: 'result'
  id: 'countermodel' | 'text' | 'steps' | 'table' | 'venn' | 'worlds'
  order: number
  shows(response: Response): boolean
  /** A Svelte component taking ResultProps. */
  component: unknown
}

export interface ToolProps {
  /** The whole argument as the editor saves it, unfinished parts included. */
  argument: string
  /** Nothing has been entered. */
  blank: boolean
  /** Replaces the argument (undo brings the old one back); false if the text is not a saved argument. */
  load(argument: string): boolean
  /** The name of the saved argument that is open, or ''. */
  opened: string
  /** Says which one is open; belongs to the undo step before it. */
  open(name: string): void
}

/** What a feature adds to the top right corner. */
export interface CornerTool {
  kind: 'corner'
  order: number
  /** A Svelte component taking ToolProps. */
  component: unknown
}

/** The axioms among the rows of the argument. */
export interface Theory {
  name: string
  /** Null while one of them is unfinished. */
  axioms: { id: string; formula: Formula; label?: Label }[] | null
}

export interface PanelProps {
  logic: string
  /** Of the argument, without a conclusion at odds with the premises. */
  symbols: { kind: Kind; symbol: string; places: number }[]
  names: Names
  /** `typing` names the field being typed in, so that a burst of typing is one undo step. */
  rename(names: Names, typing?: string): void
  /** Goes up when the argument is cleared or another one is loaded. */
  started: number
  /** The name of the dictionary that is open, or ''. */
  opened: string
  /** Says which one is open; belongs to the undo step before it. */
  open(name: string): void
  theory: Theory
  /** Replaces the axioms; null removes them. False if the argument uses something that the theory's logic lacks. */
  adopt(theory: { name: string; logic: string; axioms: Formula[]; labels?: Label[]; names: Names } | null): boolean
  nameTheory(name: string): void
  /** The finished premises, axioms first. */
  premises: { id: string; formula: Formula; axiom: boolean }[]
  /** Whether a premise is left out: not finished, or at odds with the others in its symbols. */
  unfinished: boolean
  /** Null while unfinished, or at odds with the premises in its symbols. */
  conclusion: Formula | null
  /** Adds premises and, if given, replaces the conclusion. */
  add(premises: Formula[], conclusion?: Formula): void
  /** Makes a statement or its negation a premise, or neither of them. */
  assume(formula: Formula, value: boolean | null): void
  answered: { request: Request; response: Response } | null
  print(formula: Formula): string
  /** With symbols, even if names are shown. */
  spell(formula: Formula): string
  parse(text: string): ParseResult
  rows: Record<string, string>
  /** Answers apart from the main argument; a new question replaces a running one. */
  check: Solve
  /** A Svelte snippet taking a formula and a caption: a block to drag or click. */
  block: unknown
}

/** What a feature adds to the right panel; its name is the text `panel.<id>`. */
export interface PanelTab {
  kind: 'panel'
  id: 'dictionary' | 'explore' | 'induction' | 'deduction'
  order: number
  /** Whether it has something to say about the argument; otherwise its tab is disabled. */
  shows?(logic: string, response: Response | undefined): boolean
  /** A Svelte component taking PanelProps. */
  component: unknown
}

export interface AxiomProps {
  formula: Formula
  names: Names
}

/** Named theories. Each part is a Svelte component, taking PanelProps if not said otherwise. */
export interface TheoryTool {
  kind: 'theory'
  id: 'theory'
  order: number
  /** A tab of the right panel: opens and saves theories. */
  component: unknown
  /** Below an axiom; takes AxiomProps. */
  axiom: unknown
  /** Below all axioms. */
  theorems: unknown
  /** Below the verdict. */
  verdict: unknown
}

export type Feature = ResultView | CornerTool | PanelTab | TheoryTool

export type Solve = (request: Request) => Promise<Response>

export type ParseCode =
  | 'unexpected' // this character cannot stand here
  | 'letter' // a letter that is not a–z, e.g. uppercase or Cyrillic
  | 'operand' // a formula is missing here
  | 'bracket' // unmatched bracket
  | 'chain' // such as a ↔ b ↔ c: brackets are needed
  | 'term' // a name or variable is missing here
  | 'variable' // a variable v–z is needed here
  | 'first-order' // the logic has no predicates and quantifiers
  | 'modal' // the logic has no □ and ◇
  | 'limit' // over LIMITS.chars or LIMITS.depth

export type ParseResult<T = Formula> = { ok: true; formula: T } | { ok: false; code: ParseCode; at: number }

export interface Syntax {
  parse(text: string, logic: Logic): ParseResult
  /** `variable`: only a variable will do. */
  parseTerm(text: string, variable: boolean): ParseResult<Term>
  print(formula: Formula | Term, logic: Logic): string
  /** Whether `child` needs brackets as operand number `index` of `parent`. */
  brackets(parent: Op, index: number, child: Op, logic: Logic): boolean
}
