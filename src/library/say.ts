import { parts, symbolsIn, wording, type Formula, type Names, type Term } from '../contract'
import { i18n, t, type Lang } from '../i18n/index.svelte'

type Predicate = Extract<Formula, { op: 'pred' }>
/** `open`: what follows could be read as part of it, so inside another sentence it needs brackets. */
interface Clause {
  text: string
  open?: boolean
}

/** Denies a verb phrase, where the language has a simple way to do so. */
const deny: Record<Lang, (verb: string) => string | undefined> = {
  en: (verb) => (/^(is|are|was|were|can|will)(?= |$)/.test(verb) ? verb.replace(/^\w+/, '$& not') : undefined),
  uk: (verb) => (verb.startsWith('— ') ? verb.replace('— ', '— не ') : `не ${verb}`),
}

/** One formula as a clause, without capital letter and full stop. */
export function say(formula: Formula, names: Names): string {
  const term = (a: Term) => (a.op === 'const' && wording(names, 'const', a.name, i18n.lang).name) || a.name

  /** What a predicate says of its first argument; undefined if there are no words for a relation. */
  const phrase = (f: Predicate, form: 'is' | 'are' = 'is'): string | undefined => {
    const words = wording(names, 'pred', f.name, i18n.lang)
    if (words.plural && f.args.length > 1) return // “is a man” and “men” fit one thing only
    const others = f.args.slice(1).map(term)
    const verb = words[form] ?? (form === 'is' && !others.length ? t('say.is', { name: words.name ?? f.name }) : undefined)
    return verb && others.reduce((text, o) => (text.includes('…') ? text.replace('…', () => o) : `${text} ${o}`), verb)
  }
  /** Its words are in another language, so the rules of this one cannot deny them. */
  const foreign = (f: Formula) => f.op === 'pred' && !!names.pred?.[f.name] && !names.pred[f.name]![i18n.lang]
  /** The phrase, if the predicate says something of the variable and nothing else of it. */
  const about = (f: Formula, x: string, form?: 'is' | 'are') =>
    f.op === 'pred' && f.args.filter((a) => a.name === x).length === 1 && f.args[0]!.name === x ? phrase(f, form) : undefined
  const plural = (f: Formula, x: string) =>
    f.op === 'pred' && f.args.length === 1 && f.args[0]!.name === x ? wording(names, 'pred', f.name, i18n.lang).plural : undefined

  /** “All men are mortal” and the like. */
  const familiar = (f: Extract<Formula, { op: 'forall' | 'exists' }>, denied: boolean): string | undefined => {
    const [{ name: x }, body] = f.args
    const whole = about(body, x)
    if (whole) {
      if (denied) return f.op === 'exists' && !foreign(body) ? t('say.nothing', { b: whole }) : undefined
      return t(f.op === 'forall' ? 'say.everything' : 'say.something', { b: whole })
    }
    if (body.op !== (f.op === 'forall' ? 'imp' : 'and')) return
    const [first, second] = parts(body) as [Formula, Formula]
    const a = about(first, x)
    const negative = second.op === 'not'
    const target = negative ? second.args[0] : second
    let [b, are] = [about(target, x), about(target, x, 'are')]
    if (!a || !b || ((denied || negative) && foreign(target))) return
    const many = plural(first, x)
    // “no A are B” is said for both ∀x (A → ¬B) and ¬∃x (A ∧ B)
    if (f.op === 'forall' ? negative : denied && !negative) {
      if (denied && f.op === 'forall') return
      return many && are ? t('say.no', { plural: many, are }) : t('say.nothing-that', { a, b })
    }
    if (denied) return
    if (negative) {
      b = deny[i18n.lang](b)
      are = are && deny[i18n.lang](are)
      if (!b) return
    }
    const [short, long] = f.op === 'forall' ? (['say.all', 'say.every'] as const) : (['say.some', 'say.something-that'] as const)
    return many && are ? t(short, { plural: many, are }) : t(long, { a, b })
  }

  const inside = (c: Clause) => (c.open ? `(${c.text})` : c.text)

  const clause = (f: Formula): Clause => {
    switch (f.op) {
      case 'atom':
        return { text: wording(names, 'atom', f.name, i18n.lang).name ?? f.name }
      case 'top':
      case 'bottom':
        return { text: t(`say.${f.op}`) }
      case 'eq':
        return { text: t('say.eq', { a: term(f.args[0]), b: term(f.args[1]) }) }
      case 'pred': {
        const verb = phrase(f)
        const name = wording(names, 'pred', f.name, i18n.lang).name ?? f.name
        return { text: verb ? `${term(f.args[0]!)} ${verb}` : `${name}(${f.args.map(term).join(', ')})` }
      }
      case 'forall':
      case 'exists': {
        const text = familiar(f, false)
        if (text) return { text }
        // “for every x, y” in place of “for every x, for every y”
        const variables = [f.args[0].name]
        let body = f.args[1]
        while (body.op === f.op && !variables.includes(body.args[0].name) && !familiar(body, false)) {
          variables.push(body.args[0].name)
          body = body.args[1]
        }
        return { text: t(`say.${f.op}`, { x: variables.join(', '), a: clause(body).text }), open: true }
      }
      case 'not': {
        const g = f.args[0]
        if (g.op === 'eq') return { text: t('say.not-eq', { a: term(g.args[0]), b: term(g.args[1]) }) }
        if (g.op === 'pred') {
          const verb = phrase(g)
          const denied = verb && !foreign(g) && deny[i18n.lang](verb)
          if (denied) return { text: `${term(g.args[0]!)} ${denied}` }
        }
        const text = g.op === 'forall' || g.op === 'exists' ? familiar(g, true) : undefined
        return text ? { text } : { text: t('say.not', { a: inside(clause(g)) }), open: true }
      }
      case 'box':
      case 'diamond':
        return { text: t(`say.${f.op}`, { a: inside(clause(f.args[0])) }), open: true }
      case 'imp': {
        const [a, b] = f.args
        // “if … , then” already encloses the first part, unless it has a comma of its own
        const first = a.op === 'imp' || a.op === 'iff' || a.op === 'forall' || a.op === 'exists' ? inside(clause(a)) : clause(a).text
        return { text: t('say.imp', { a: first, b: b.op === 'iff' ? inside(clause(b)) : clause(b).text }), open: true }
      }
      default: {
        const [a, b] = f.args.map((g) => (g.op === f.op && f.op !== 'iff' ? clause(g).text : inside(clause(g)))) as [string, string]
        return { text: t(`say.${f.op}`, { a, b }), open: true }
      }
    }
  }
  return clause(formula).text
}

/** The argument as sentences; `unnamed` symbols keep their letters, also at the start. */
export function sentences(premises: Formula[], conclusion: Formula, names: Names, unnamed: string[]): string[] {
  const sentence = (text: string) => {
    const symbol = unnamed.some((s) => text === s || text.startsWith(`${s} `))
    return `${symbol ? text : text.charAt(0).toUpperCase() + text.slice(1)}.`
  }
  const last = say(conclusion, names)
  return [...premises.map((p) => say(p, names)), premises.length ? t('say.therefore', { a: last }) : last].map(sentence)
}

/** The symbols that have no name yet. */
export const missing = (formulas: Formula[], names: Names): string[] =>
  symbolsIn(formulas).flatMap(({ kind, symbol }) => {
    const { name, is } = wording(names, kind, symbol, i18n.lang)
    return name || is ? [] : [symbol]
  })
