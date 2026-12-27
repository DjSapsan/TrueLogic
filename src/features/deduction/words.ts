import { t } from '../../i18n/index.svelte'
import type { Line, Rule } from './check'

const SIGNS: Partial<Record<Rule, string>> = {
  assume: '',
  'ex-falso': '⊥',
  'double-negation': '¬¬',
  'modus-tollens': 'MT',
  'disjunctive-syllogism': 'DS',
  'eq-symmetry': '=',
}
const CONNECTIVES: Record<string, string> = { and: '∧', or: '∨', imp: '→', not: '¬', iff: '↔', top: '⊤', forall: '∀', exists: '∃', eq: '=' }

/** The short name of a rule, such as ∧I. */
export function sign({ rule, own }: Line): string {
  if (own) return own.name
  const known = SIGNS[rule]
  if (known !== undefined) return known + (rule === 'ex-falso' || rule === 'double-negation' ? t('deduce.e') : '')
  const [op, kind] = rule.split('-') as [string, string]
  return CONNECTIVES[op] + t(kind === 'intro' ? 'deduce.i' : 'deduce.e')
}

/** Line numbers, subproofs as ranges. */
export function citation({ rule, from }: Line): string {
  const single = { 'imp-intro': 0, 'not-intro': 0, 'or-elim': 1, 'exists-elim': 1 }[rule as string] ?? from.length
  const ranges = from.slice(single).flatMap((n, i, all) => (i % 2 ? [] : `${n + 1}${all[i + 1]! < n ? ', ' : '–'}${all[i + 1]! + 1}`))
  return [...from.slice(0, single).map((n) => `${n + 1}`), ...ranges].join(', ')
}
