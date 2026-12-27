import { expect, test } from 'vitest'
import { isFirstOrder, LIMITS, matches, parts, schema, type Formula, type Proof, type Request, type Response, type Term } from '../contract'
import { syntax } from '../syntax'
import { derive } from './derive'
import { interner } from './intern'
import { logics } from './logics'
import { enough } from './models'
import { satisfy } from './sat'
import { solve } from './solve'

const logic = logics.find((l) => l.firstOrder)!
const read = (text: string): Formula => {
  const result = syntax.parse(text, logic)
  if (!result.ok) throw new Error(`${text}: ${result.code}`)
  return result.formula
}
const argument = (premises: Formula[], conclusion: Formula): Request => ({
  v: 1,
  id: 'x',
  logic: logic.id,
  premises: premises.map((formula, i) => ({ id: `${i}`, formula })),
  conclusion,
})
/** Premises separated by commas outside brackets, then ∴ and the conclusion. */
const ask = (text: string, limits = LIMITS) => {
  const [before, after] = text.split('∴') as [string, string]
  const premises = before.split(/,(?![^(]*\))/).filter((t) => t.trim())
  return solve(argument(premises.map(read), read(after)), limits)
}

function mulberry32(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * below)
  }
}

// Oracle: tries every world of a given size.
interface World {
  size: number
  names: Record<string, number>
  holds(predicate: string, things: number[]): boolean
}
type Test = (w: World, at: Record<string, number>) => boolean
const compiled = new WeakMap<Formula, Test>()
function compile(f: Formula): Test {
  const [a, b] = parts(f).map(compile) as [Test, Test]
  const things = f.op === 'pred' || f.op === 'eq' ? f.args : []
  const thing = (t: Term, w: World, at: Record<string, number>) => (t.op === 'var' ? at : w.names)[t.name]!
  switch (f.op) {
    case 'atom':
      return (w) => w.holds(f.name, [])
    case 'top':
    case 'bottom':
      return () => f.op === 'top'
    case 'pred':
      return (w, at) => w.holds(f.name, things.map((t) => thing(t, w, at)))
    case 'eq':
      return (w, at) => thing(f.args[0], w, at) === thing(f.args[1], w, at)
    case 'forall':
    case 'exists': {
      const some = f.op === 'exists'
      return (w, at) => {
        const inner = { ...at }
        for (let n = 0; n < w.size; n++) {
          inner[f.args[0].name] = n
          if (a(w, inner) === some) return some
        }
        return !some
      }
    }
    case 'box':
    case 'diamond':
      throw new Error(f.op)
    case 'not':
      return (w, at) => !a(w, at)
    case 'and':
      return (w, at) => a(w, at) && b(w, at)
    case 'or':
      return (w, at) => a(w, at) || b(w, at)
    case 'imp':
      return (w, at) => !a(w, at) || b(w, at)
    case 'iff':
      return (w, at) => a(w, at) === b(w, at)
  }
}
function truth(f: Formula, w: World): boolean {
  if (!compiled.has(f)) compiled.set(f, compile(f))
  return compiled.get(f)!(w, {})
}
/** Things are alike, so the first name always takes thing 0 and the second 0 or 1. */
function* worlds(size: number, predicates: Record<string, number>, names: string[]): Generator<World> {
  const start: Record<string, number> = {}
  let bits = 0
  for (const [name, places] of Object.entries(predicates)) {
    start[name] = bits
    bits += size ** places
  }
  for (let second = 0; second < Math.min(size, names.length); second++)
    for (let set = 0; set < 2 ** bits; set++)
      yield {
        size,
        names: Object.fromEntries(names.map((name, i) => [name, i * second])),
        holds: (p, things) => ((set >> (start[p]! + things.reduce((sum, t) => sum * size + t, 0))) & 1) === 1,
      }
}
const refutes = (w: World, x: Request) => x.premises.every((p) => truth(p.formula, w)) && !truth(x.conclusion, w)
function* upTo(size: number, predicates: Record<string, number>, names: string[]) {
  for (let n = 1; n <= size; n++) yield* worlds(n, predicates, names)
}
const some = (all: Iterable<World>, wanted: (w: World) => boolean) => {
  for (const w of all) if (wanted(w)) return true
  return false
}
function reported({ countermodel, structure }: Response): World {
  const { domain, constants, predicates } = structure!
  return {
    size: domain.length,
    names: Object.fromEntries(Object.entries(constants).map(([c, thing]) => [c, domain.indexOf(thing)])),
    holds: (p, things) =>
      things.length ? predicates[p]!.some((row) => row.every((d, i) => d === domain[things[i]!])) : countermodel![p] === true,
  }
}

// Checker: every step of a proof must be an instance of its rule.
const text = (f: Formula) => syntax.print(f, logic)
const put = (f: Formula, variable: string, name: string): Formula => {
  if (f.op === 'pred' || f.op === 'eq')
    return { ...f, args: f.args.map((t) => (t.name === variable ? { op: 'const', name } : t)) } as Formula
  if (f.op === 'forall' || f.op === 'exists')
    return f.args[0].name === variable ? f : { ...f, args: [f.args[0], put(f.args[1], variable, name)] }
  return parts(f).length ? ({ ...f, args: parts(f).map((p) => put(p, variable, name)) } as Formula) : f
}
const namesIn = (f: Formula): string[] =>
  f.op === 'pred' || f.op === 'eq' ? f.args.flatMap((t) => (t.op === 'const' ? t.name : [])) : parts(f).flatMap(namesIn)
/** The name for which `f` is an instance of the quantified formula; '' if any will do. */
const instanceOf = (f: Formula, q: Formula): string | undefined => {
  if (q.op !== 'forall' && q.op !== 'exists') return
  const [x, body] = q.args
  if (text(put(body, x.name, 'z9')) === text(body) && text(f) === text(body)) return ''
  return namesIn(f).find((name) => text(put(body, x.name, name)) === text(f))
}
const without = (f: Formula): [Formula, boolean] => {
  let sign = true
  for (; f.op === 'not'; f = f.args[0]) sign = !sign
  return [f, sign]
}
const signedText = (f: Formula) => {
  const [g, sign] = without(f)
  return `${sign} ${text(g)}`
}
/** Whether the formulas exclude each other as propositional forms, once one of `cases` must hold. */
function follows(from: Formula[], cases: Formula[][]) {
  const opaque = [...new Set([...from, ...cases.flat()].flatMap(function inner(f): string[] {
    return isFirstOrder(f) || f.op === 'atom' ? [text(f)] : parts(f).flatMap(inner)
  }))]
  const value = (f: Formula, row: number): boolean => {
    if (isFirstOrder(f) || f.op === 'atom') return ((row >> opaque.indexOf(text(f))) & 1) === 1
    if (f.op === 'top' || f.op === 'bottom') return f.op === 'top'
    const [a, b] = parts(f).map((p) => value(p, row)) as [boolean, boolean]
    return { not: !a, and: a && b, or: a || b, imp: !a || b, iff: a === b }[f.op as 'and']
  }
  for (let row = 0; row < 2 ** opaque.length; row++)
    if (from.every((f) => value(f, row)) && !cases.some((c) => c.every((f) => value(f, row)))) return false
  return true
}
/** Replaces names that the equations make equal by one of them. */
const merge = (formulas: Formula[]) => {
  for (const f of formulas) {
    const [a, b] = f.op === 'eq' ? f.args : []
    if (a && b && a.name !== b.name) return merge(formulas.map((g) => put(renameable(g, b.name), '?', a.name)))
  }
  return formulas
}
const renameable = (f: Formula, name: string): Formula =>
  f.op === 'pred' || f.op === 'eq'
    ? ({ ...f, args: f.args.map((t) => (t.name === name ? { op: 'var', name: '?' } : t)) } as Formula)
    : parts(f).length && !isFirstOrder(f)
      ? ({ ...f, args: parts(f).map((p) => renameable(p, name)) } as Formula)
      : f
const absurd = (formulas: Formula[]) => {
  const merged = merge(formulas)
  const trivial = merged.filter((f) => f.op !== 'eq' || f.args[0].name !== f.args[1].name)
  return trivial.some((f) => {
    const [g, sign] = without(f)
    return !sign && g.op === 'eq' && g.args[0].name === g.args[1].name
  }) || follows(trivial, [])
}

function checkTableau(node: Proof, lines = new Map<string, Formula>()) {
  const here = new Map(lines)
  node.formulas.forEach((f, i) => here.set(node.ids![i]!, f))
  const cite = (p: Proof) => p.from.map((id) => here.get(id)!)
  expect(node.children.length).toBeGreaterThan(0)
  for (const child of node.children) expect(cite(child)).not.toContain(undefined)
  const [child] = node.children as [Proof]
  if (child.closed) return expect(absurd(cite(child)), cite(child).map(text).join('; ')).toBe(true)
  const [, op, sign] = /^(\w+)-(\w+)$/.exec(child.rule)!
  if (op === 'forall' || op === 'exists') {
    const [cited] = cite(child).map((f) => without(f)[0]) as unknown as [Extract<Formula, { op: 'forall' | 'exists' }>]
    const strip = (f: Formula, negated: boolean) => (negated ? without({ op: 'not', args: [f] }) : without(f))
    const [f] = child.formulas as [Formula]
    expect(node.children.length).toBe(1)
    const found = [...namesIn(f), 'z9'].find((name) => {
      const [a, s] = strip(put(cited.args[1], cited.args[0].name, name), sign === 'false')
      const [b, t] = without(f)
      return text(a) === text(b) && s === t
    })
    expect(found, `${text(f)} from ${text(cited)}`).toBeDefined()
    if ((op === 'exists') === (sign === 'true') && text(put(cited.args[1], cited.args[0].name, 'z9')) !== text(cited.args[1]))
      expect([...here.values()].flatMap(namesIn)).not.toContain(found)
  } else expect(follows(cite(child), node.children.map((c) => c.formulas))).toBe(true)
  for (const c of node.children) checkTableau(c, here)
}

function checkDerivation(node: Proof, premises: Request['premises'], goal: Formula) {
  const f = node.formulas[0]!
  const from = node.children.map((c) => c.formulas[0]!)
  const given = [...premises.map((p) => p.formula), goal].flatMap(namesIn)
  const ok = () => {
    switch (node.rule) {
      case 'premise':
        return text(premises.find((p) => p.id === node.from[0])!.formula) === text(f)
      case 'universal-instantiation':
        return from[0]!.op === 'forall' && instanceOf(f, from[0]!) !== undefined
      case 'existential-instantiation': {
        const name = instanceOf(f, from[0]!)
        return from[0]!.op === 'exists' && name !== undefined && !given.includes(name) && !namesIn(from[0]!).includes(name)
      }
      case 'existential-generalization':
        return f.op === 'exists' && instanceOf(from[0]!, f) !== undefined
      case 'universal-generalization': {
        const name = instanceOf(from[0]!, f)
        return f.op === 'forall' && name !== undefined && !given.includes(name)
      }
      case 'quantifier-negation': {
        const [g] = without(from[0]!) as unknown as [Extract<Formula, { op: 'forall' | 'exists' }>]
        const h = f as typeof g
        return h.op !== g.op && signedText(h.args[1]) !== signedText(g.args[1]) && follows([h.args[1], g.args[1]], [])
      }
      case 'reflexivity':
        return f.op === 'eq' && f.args[0].name === f.args[1].name
      case 'identity':
        return absurd([...from, { op: 'not', args: [f] }])
      default:
        return follows(from, [[f]])
    }
  }
  expect(ok(), `${node.rule}: ${from.map(text).join('; ')} ∴ ${text(f)}`).toBe(true)
  node.children.forEach((c) => checkDerivation(c, premises, goal))
}

function checkProof({ proof, conflict }: Response, { premises, conclusion }: Request) {
  if (proof!.rule === 'omitted') return
  if (proof!.rule === 'assumption') checkTableau(proof!)
  else checkDerivation(proof!, premises, conflict ? { op: 'bottom' } : conclusion)
}

function random(below: (n: number) => number, predicates: Record<string, number>, names: string[], identity: boolean): Request {
  const term = (bound: string[]): Term => {
    const pool = [...bound, ...bound, ...names]
    const name = pool[below(pool.length)]!
    return { op: names.includes(name) ? 'const' : 'var', name }
  }
  const make = (size: number, bound: string[]): Formula => {
    if (size < 2 && names.length + bound.length) {
      if (identity && !below(3)) return { op: 'eq', args: [term(bound), term(bound)] }
      const [name, places] = Object.entries(predicates)[below(Object.keys(predicates).length)]!
      return { op: 'pred', name, args: Array.from({ length: places }, () => term(bound)) }
    }
    const kind = below(8)
    if (kind < 3 || size < 2) {
      const name = ['x', 'y'][below(2)]!
      return { op: below(2) ? 'forall' : 'exists', args: [{ op: 'var', name }, make(size - 1, [...bound, name])] }
    }
    if (kind < 4) return { op: 'not', args: [make(size - 1, bound)] }
    const left = 1 + below(size - 1)
    return { op: (['and', 'or', 'imp', 'iff'] as const)[below(4)]!, args: [make(left, bound), make(size - left, bound)] }
  }
  return argument(Array.from({ length: 1 + below(3) }, () => make(1 + below(6), [])), make(1 + below(6), []))
}

/** Random arguments from the given letters; `check` gets each with its answer. */
function sample(total: number, predicates: Record<string, number>, names: string[], identity: boolean, check: (x: Request, r: Response) => void) {
  const slow: number[] = []
  for (let seed = 0; seed < total; seed++) {
    const request = random(mulberry32(seed), predicates, names, identity)
    const start = performance.now()
    const result = solve(request)
    slow.push(performance.now() - start)
    try {
      expect(matches(schema.$defs.response!, result, schema.$defs)).toBe(true)
      if (result.status === 'invalid') expect(refutes(reported(result), request)).toBe(true)
      if (result.status === 'valid') checkProof(result, request)
      check(request, result)
    } catch (cause) {
      const shown = [...request.premises.map((p) => p.formula), request.conclusion].map(text).join(' ; ')
      throw new Error(`seed ${seed}: ${shown}: ${cause}`, { cause })
    }
  }
  return slow.sort((a, b) => b - a)
}

test('decides random arguments about one-place predicates exactly', () => {
  const [predicates, names] = [{ F: 1, G: 1 }, ['a', 'b']]
  const seen = { valid: 0, invalid: 0, clash: 0, omitted: 0, venn: 0 }
  sample(1500, predicates, names, false, (x, r) => {
    // Two predicates tell at most four things apart, so four are always enough.
    const counter = some(worlds(4, predicates, names), (w) => refutes(w, x))
    expect(r.status).toBe(counter ? 'invalid' : 'valid')
    seen[counter ? 'invalid' : 'valid']++
    if (r.proof?.rule === 'omitted') seen.omitted++
    const possible = [...worlds(4, predicates, names)].filter((w) => x.premises.every((p) => truth(p.formula, w)))
    if (!counter) expect(r.warnings.includes('inconsistent-premises')).toBe(!possible.length)
    if (!possible.length) seen.clash++
    if (!r.venn) return
    seen.venn++
    const region = (w: World, thing: number) => r.venn!.predicates.reduce((n, p, i) => n | (w.holds(p, [thing]) ? 1 << i : 0), 0)
    const inhabited = possible.map((w) => new Set([0, 1, 2, 3].map((n) => region(w, n))))
    const all = Array.from({ length: 2 ** r.venn.predicates.length }, (_, i) => i)
    expect(r.venn.empty).toEqual(all.filter((n) => !inhabited.some((set) => set.has(n))))
    for (const set of r.venn.some) expect(inhabited.every((i) => set.some((n) => i.has(n)))).toBe(true)
    for (const [name, places] of Object.entries(r.venn.constants))
      expect(places).toEqual(all.filter((n) => possible.some((w) => region(w, w.names[name]!) === n)))
  })
  expect(Math.min(seen.valid, seen.invalid)).toBeGreaterThan(300)
  expect(Math.min(seen.clash, seen.venn)).toBeGreaterThan(50)
  expect(seen.omitted).toBe(0)
}, 60_000)

test('decides random arguments with identity exactly', () => {
  const [predicates, names] = [{ F: 1 }, ['a', 'b']]
  sample(1500, predicates, names, true, (x, r) =>
    // Two variables and two names: larger worlds only repeat what six things can show.
    expect(r.status).toBe(some(upTo(6, predicates, names), (w) => refutes(w, x)) ? 'invalid' : 'valid'),
  )
}, 60_000)

test('never contradicts small worlds on random arguments about relations', () => {
  const [predicates, names] = [{ F: 1, R: 2 }, ['a']]
  let unknown = 0
  const times = sample(1500, predicates, names, true, (x, r) => {
    if (r.status === 'unknown') unknown++
    else if (some(upTo(2, predicates, names), (w) => refutes(w, x))) expect(r.status).toBe('invalid')
  })
  expect(unknown).toBeLessThan(15)
  expect(times[15]).toBeLessThan(500)
}, 120_000)

test('claims that hold in some world hold in one of as many things as are said to be enough', () => {
  const seen = { few: 0, unknown: 0, larger: 0 }
  for (const [predicates, names, size, total] of [
    [{ F: 1, G: 1 }, ['a'], 5, 1500],
    [{ F: 1, R: 2 }, ['a'], 3, 1500],
    [{ R: 2 }, [], 4, 300],
  ] as [Record<string, number>, string[], number, number][])
    for (let seed = 0; seed < total; seed++) {
      const { premises, conclusion } = random(mulberry32(seed), predicates, names, true)
      const tools = interner()
      const nodes = [...premises.map((p) => p.formula), conclusion]
      for (const f of nodes) nodes.push(...parts(f))
      const { shared } = tools.share(nodes)
      const claims = [...premises.map((p) => shared.get(p.formula)!), tools.not(shared.get(conclusion)!)]
      const bound = enough(claims, names)
      if (bound === undefined) seen.unknown++
      if (bound === undefined || bound >= size) continue
      seen.few++
      const holds = (w: World) => claims.every((f) => truth(f, w))
      const least = Array.from({ length: size }, (_, i) => i + 1).find((n) => some(worlds(n, predicates, names), holds))
      if (least! > 1) seen.larger++
      if (least) expect(least, `seed ${seed}: ${claims.map(text).join(' ; ')}`).toBeLessThanOrEqual(bound)
    }
  expect(Math.min(seen.few, seen.unknown)).toBeGreaterThan(200)
  expect(seen.larger).toBeGreaterThan(50)
}, 60_000)

test('no derivation of what does not follow', () => {
  const seen = { derived: 0, not: 0 }
  for (const [id, gluts] of [[logic.id, false], ['k3-first-order', false], ['lp-first-order', true]] as const)
    for (let seed = 0; seed < 1000; seed++) {
      const request = { ...random(mulberry32(seed), { F: 1, R: 2 }, ['a', 'b'], true), logic: id }
      const nodes = [...request.premises.map((p) => p.formula), request.conclusion]
      for (const f of nodes) nodes.push(...parts(f))
      const tools = interner()
      const { shared } = tools.share(nodes)
      const premises = request.premises.map((p) => ({ ...p, formula: shared.get(p.formula)! }))
      const proof = derive(premises, shared.get(request.conclusion), performance.now() + 100, tools, ['a', 'b'], gluts)
      seen[proof ? 'derived' : 'not']++
      if (proof) expect(solve(request).status, `${id} ${seed}`).toBe('valid')
    }
  expect(Math.min(seen.derived, seen.not)).toBeGreaterThan(300)
}, 60_000)

test('the clause solver agrees with trying everything', () => {
  for (let seed = 0; seed < 3000; seed++) {
    const below = mulberry32(seed)
    const count = 3 + below(8)
    const clauses = Array.from({ length: below(count * 5) }, () =>
      Array.from({ length: 1 + below(3) }, () => (1 + below(count)) * (below(2) ? 1 : -1)),
    )
    const good = (value: (v: number) => boolean) => clauses.every((c) => c.some((l) => value(Math.abs(l)) === l > 0))
    const possible = Array.from({ length: 2 ** count }, (_, row) => row).some((row) => good((v) => ((row >> (v - 1)) & 1) === 1))
    const found = satisfy(count, structuredClone(clauses), Array.from({ length: count }, (_, i) => i + 1), Infinity)
    expect(found !== null).toBe(possible)
    if (found) expect(good((v) => found[v]!)).toBe(true)
  }
})

const all = (a: string, b: string) => `∀x(${a}x → ${b}x)`
test.each<[string, string, string?]>([
  ['Socrates', `${all('H', 'M')}, Hs ∴ Ms`, 'modus-ponens'],
  ['Barbara', `${all('A', 'B')}, ${all('B', 'C')} ∴ ${all('A', 'C')}`, 'universal-generalization'],
  ['Darii', `${all('M', 'P')}, ∃x(Sx ∧ Mx) ∴ ∃x(Sx ∧ Px)`, 'existential-generalization'],
  ['quantifier negation', '¬∀xFx ∴ ∃x¬Fx', 'quantifier-negation'],
  ['renamed variable', '∀xFx ∴ ∀yFy'],
  ['reflexivity', '∴ a = a', 'reflexivity'],
  ['symmetry', 'a = b ∴ b = a', 'identity'],
  ['transitivity', 'a = b, b = c ∴ a = c', 'identity'],
  ['identicals', 'Fa, a = b ∴ Fb', 'identity'],
  ['quantifier shift', '∃x∀yRxy ∴ ∀y∃xRxy'],
  ['something exists', '∀xFx ∴ ∃xFx'],
  ['lovers', '∀x∀y(∃zRyz → Rxy), Rab ∴ ∀x∀yRxy'],
  ['drinker', '∴ ∃x(Dx → ∀yDy)'],
  ['barber', '∃x∀y(Sxy ↔ ¬Syy) ∴ ⊥'],
  ['transitive and irreflexive', '∀x∀y∀z(Rxy ∧ Ryz → Rxz), ∀x¬Rxx ∴ ∀x∀y(Rxy → ¬Ryx)'],
  ['a derivation that tableaux miss', '∀x∃yFxy, ∀x∃yGxy, ∀x∀y(Fxy ∨ Gxy → ∀z(Fyz ∨ Gyz → Hxz)) ∴ ∀x∃yHxy', 'universal-generalization'],
  ['one of each', 'Fa, Gb, Hc, Id, Je ∴ ∃v∃w∃x∃y∃z(Fv ∧ Gw ∧ Hx ∧ Iy ∧ Jz)', 'existential-generalization'],
])('%s follows', (_, x, rule) => {
  const result = ask(x)
  expect(result.status).toBe('valid')
  if (rule) expect(result.proof!.rule).toBe(rule)
  expect(result.proof!.rule).not.toBe('omitted')
})

test.each<[string, string, Response['warnings']?]>([
  ['quantifier shift', '∀x∃yRxy ∴ ∃y∀xRxy'],
  ['some from all', `${all('A', 'B')} ∴ ∃x(Ax ∧ Bx)`, ['existential-import']],
  ['Darapti', `${all('M', 'P')}, ${all('M', 'S')} ∴ ∃x(Sx ∧ Px)`, ['existential-import']],
  ['undistributed middle', `${all('A', 'B')}, Bs ∴ As`, ['affirming-consequent']],
  ['three things', '∃x∃y ¬x=y ∴ ∃x∃y∃z(¬x=y ∧ ¬y=z ∧ ¬x=z)'],
  ['a conditional about something', '∃x(Fx → Gx), Ga ∴ Fa'],
  ['another', '∃x(Fx → Gx), ¬Fa ∴ ¬Ga'],
  ['alternatives for something', '∃x(Fx ∨ Gx), Fa ∴ ¬Ga'],
  ['a condition about nothing in particular', '∀x(p → Fx) ∴ ∃xFx'],
])('%s does not follow', (_, x, warnings = []) => expect(ask(x)).toMatchObject({ status: 'invalid', warnings }))

test('shows a countermodel', () => {
  expect(ask(`${all('H', 'M')}, Ms ∴ Hs`)).toMatchObject({
    structure: { domain: ['d1'], constants: { s: 'd1' }, predicates: { H: [], M: [['d1']] } },
    venn: { predicates: ['H', 'M'], empty: [1], constants: { s: [2, 3] } },
  })
})

test('admits what it cannot decide', () => {
  // Only infinite worlds are such.
  const endless = '∀x¬Rxx, ∀x∃yRxy, ∀x∀y∀z(Rxy ∧ Ryz → Rxz) ∴ ⊥'
  const start = performance.now()
  expect(ask(endless, { ...LIMITS, ms: 200 })).toMatchObject({ status: 'unknown', warnings: ['limit-time'] })
  expect(performance.now() - start).toBeLessThan(400)
})

test('as many things as are named are enough if nothing else is said to exist', () => {
  const line = '∀x∀y∀z∀v(Px ∧ Py ∧ ¬x=y ∧ Lz ∧ Lv ∧ Ixz ∧ Iyz ∧ Ixv ∧ Iyv → z=v), La, Lb, ¬a=b, Pc, Pd, Ica, Icb, Ida'
  expect(ask(`${line}, Idb ∴ c = d`)).toMatchObject({ status: 'valid', warnings: [] })
  expect(ask(`${line} ∴ c = d`).status).toBe('invalid')
})

test('ends in time however deep quantifiers are nested', () => {
  const some = (n: number) => Array.from({ length: n }, (_, i) => `∃x${i}`).join('')
  const different = Array.from({ length: 36 }, (_, i) => [Math.floor(i / 6), i % 6 + 3]).filter(([a, b]) => a! < b!).map(([a, b]) => `¬x${a} = x${b}`).join(' ∧ ')
  for (const text of [
    '∀v∀w∀x∀y∀z(Rvwx ∧ Rxyz → Rvwz), ∀x∃y∃zRxyz, ∀x∀y¬Rxyx ∴ ⊥',
    `Fa, Fb, Fc, Fd, Fe, Ff, Gabcdefa ∴ ${some(7)}G(x0, x1, x2, x3, x4, x5, x6)`,
    `${some(9)}(${different}) ∴ ⊥`,
  ]) {
    const start = performance.now()
    expect(ask(text, { ...LIMITS, ms: 500 }).status).not.toBe('error')
    expect(performance.now() - start, text).toBeLessThan(900)
  }
}, 20_000)

test('refuses open formulas, changing places and predicates in propositional logic', () => {
  const bad = { status: 'error', error: 'bad-request' }
  expect(solve(argument([], read('Fx')))).toMatchObject(bad)
  expect(solve(argument([read('Fa')], read('Fab')))).toMatchObject(bad)
  expect(solve({ ...argument([], read('Fa')), logic: 'classical-propositional' })).toMatchObject(bad)
})
