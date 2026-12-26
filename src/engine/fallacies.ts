import type { FallacyCode, Formula } from '../contract'

/** Well-known invalid forms. Formulas are shared, so equal means identical. */
export function fallacies(premises: Formula[], conclusion: Formula): FallacyCode[] {
  const denies = (f: Formula, g: Formula) =>
    (f.op === 'not' && f.args[0] === g) || (g.op === 'not' && g.args[0] === f)
  const found = new Set<FallacyCode>()
  for (const f of premises)
    for (const g of premises) {
      if (f.op === 'imp') {
        const [a, c] = f.args
        if (g === c && conclusion === a) found.add('affirming-consequent')
        if (denies(g, a) && denies(conclusion, c)) found.add('denying-antecedent')
      }
      if (f.op === 'or') {
        const [a, b] = f.args
        if ((g === a && denies(conclusion, b)) || (g === b && denies(conclusion, a))) found.add('affirming-disjunct')
      }
    }
  return [...found]
}
