import { expect, test } from 'vitest'
import { LIMITS, matches, parts, schema, type Formula, type Logic, type Proof, type Request, type Response, type Term } from '../contract'
import { syntax } from '../syntax'
import { logics } from './logics'
import { solve } from './solve'

const K3 = logics.find((l) => l.id === 'k3-first-order')!
const LP = logics.find((l) => l.id === 'lp-first-order')!
const read = (text: string): Formula => {
  const result = syntax.parse(text, K3)
  if (!result.ok) throw new Error(`${text}: ${result.code}`)
  return result.formula
}
const argument = (logic: Logic, premises: Formula[], conclusion: Formula): Request => ({
  v: 1,
  id: 'x',
  logic: logic.id,
  premises: premises.map((formula, i) => ({ id: `${i}`, formula })),
  conclusion,
})

// Oracle: whether a formula is told true and whether it is told false, apart from each other.
type Told = [yes: boolean, no: boolean]
interface World {
  size: number
  names: Record<string, number>
  told(predicate: string, things: number[]): Told
}
function told(f: Formula, w: World, at: Record<string, number> = {}): Told {
  const thing = (t: Term) => (t.op === 'var' ? at[t.name] : w.names[t.name])!
  switch (f.op) {
    case 'atom':
      return w.told(f.name, [])
    case 'top':
      return [true, false]
    case 'bottom':
      return [false, true]
    case 'pred':
      return w.told(f.name, f.args.map(thing))
    case 'eq': {
      const same = thing(f.args[0]) === thing(f.args[1])
      return [same, !same]
    }
    case 'forall':
    case 'exists': {
      const all = Array.from({ length: w.size }, (_, i) => told(f.args[1], w, { ...at, [f.args[0].name]: i }))
      const [every, some] = [(i: 0 | 1) => all.every((v) => v[i]), (i: 0 | 1) => all.some((v) => v[i])]
      return f.op === 'forall' ? [every(0), some(1)] : [some(0), every(1)]
    }
  }
  const [a, b] = parts(f).map((g) => told(g, w, at)) as [Told, Told]
  if (f.op === 'not') return [a[1], a[0]]
  if (f.op === 'and') return [a[0] && b[0], a[1] || b[1]]
  if (f.op === 'or') return [a[0] || b[0], a[1] && b[1]]
  if (f.op === 'imp') return [a[1] || b[0], a[0] && b[1]]
  return [(a[0] && b[0]) || (a[1] && b[1]), (a[0] && b[1]) || (a[1] && b[0])]
}
const yes = (f: Formula, w: World) => told(f, w)[0]

/** Every world of up to `size` things in which each fact has one of `values`. */
function* worlds(size: number, predicates: Record<string, number>, names: string[], values: Told[]): Generator<World> {
  for (let n = 1; n <= size; n++) {
    const keys = Object.entries(predicates).flatMap(([p, places]) => Array.from({ length: n ** places }, (_, i) => `${p}${i}`))
    for (let named = 0; named < n ** names.length; named++)
      for (let set = 0; set < values.length ** keys.length; set++) {
        const facts = new Map(keys.map((k, i) => [k, values[Math.floor(set / values.length ** i) % values.length]!]))
        yield {
          size: n,
          names: Object.fromEntries(names.map((name, i) => [name, Math.floor(named / n ** i) % n])),
          told: (p, things) => facts.get(p + things.reduce((sum, t) => sum * n + t, 0))!,
        }
      }
  }
}
const T: Told = [true, false]
const F: Told = [false, true]
const third = (logic: Logic): Told => (logic.middle === 'both' ? [true, true] : [false, false])

function reported({ countermodel, structure }: Response, logic: Logic): World {
  const { domain, constants, predicates, middle } = structure!
  const among = (tuples: string[][], things: number[]) => tuples.some((row) => row.every((d, i) => d === domain[things[i]!]))
  return {
    size: domain.length,
    names: Object.fromEntries(Object.entries(constants).map(([c, thing]) => [c, domain.indexOf(thing)])),
    told: (p, things) => {
      if (!things.length) return typeof countermodel![p] === 'string' ? third(logic) : countermodel![p] ? T : F
      return among(predicates[p]!, things) ? T : among(middle!.predicates[p]!, things) ? third(logic) : F
    },
  }
}

function mulberry32(seed: number) {
  return (below: number) => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 2 ** 32) * below)
  }
}
function randomArgument(seed: number, logic: Logic, predicates: Record<string, number>, names: string[], identity: boolean): Request {
  const below = mulberry32(seed)
  const term = (bound: string[]): Term => {
    const pool = [...bound, ...bound, ...names]
    const name = pool[below(pool.length)]!
    return { op: names.includes(name) ? 'const' : 'var', name }
  }
  const make = (size: number, bound: string[]): Formula => {
    if (size < 2) {
      if (identity && !below(4)) return { op: 'eq', args: [term(bound), term(bound)] }
      const [name, places] = Object.entries(predicates)[below(Object.keys(predicates).length)]!
      return { op: 'pred', name, args: Array.from({ length: places }, () => term(bound)) }
    }
    const kind = below(8)
    if (kind < 3) {
      const name = ['x', 'y'][below(2)]!
      return { op: below(2) ? 'forall' : 'exists', args: [{ op: 'var', name }, make(size - 1, [...bound, name])] }
    }
    if (kind < 5) return { op: 'not', args: [make(size - 1, bound)] }
    const left = 1 + below(size - 1)
    return { op: (['and', 'or', 'imp', 'iff'] as const)[below(4)]!, args: [make(left, bound), make(size - left, bound)] }
  }
  return argument(logic, Array.from({ length: 1 + below(3) }, () => make(1 + below(5), [])), make(1 + below(5), []))
}

const constantsIn = (f: Formula): string[] => (f.op === 'pred' || f.op === 'eq' ? f.args.flatMap((t) => (t.op === 'const' ? t.name : [])) : parts(f).flatMap(constantsIn))
const everything = (p: Proof): Formula[] => [...p.formulas, ...p.children.flatMap(everything)]

/** Checks each step in all worlds of up to two things; returns whether the proof was small enough for that. */
function checkProof(proof: Proof, logic: Logic, predicates: Record<string, number>, premises: Formula[]): boolean {
  const names = [...new Set(everything(proof).flatMap(constantsIn))]
  if (names.length > 4) return false
  const all = [...worlds(2, predicates, names, [T, third(logic), F])]
  if (proof.rule === 'assumption') {
    const visit = (node: Proof, before: [Formula, boolean][], left: World[]) => {
      const here = [...before, ...node.formulas.map((f, i): [Formula, boolean] => [f, node.signs![i]!])]
      const fits = (n: Proof, w: World) => n.formulas.every((f, i) => yes(f, w) === n.signs![i])
      left = left.filter((w) => fits(node, w))
      if (node.closed) return expect(left).toEqual([])
      const [first] = node.children
      if (first!.rule === 'forall-false' || first!.rule === 'exists-true') {
        const used = new Set(here.flatMap(([f]) => constantsIn(f)))
        const added = first!.formulas.flatMap(constantsIn).filter((c) => !used.has(c))
        if (added.length) expect(new Set(added).size).toBe(1)
      } else for (const w of left) expect(node.children.some((c) => c.closed || fits(c, w)), first!.rule).toBe(true)
      for (const child of node.children) visit(child, here, left)
    }
    visit(proof, [], all)
    return true
  }
  const visit = (node: Proof) => {
    const [f] = node.formulas as [Formula]
    if (node.rule === 'premise') return expect(premises).toContainEqual(f)
    if (node.rule !== 'existential-instantiation' && node.rule !== 'universal-generalization')
      for (const w of all) if (node.children.every((c) => yes(c.formulas[0]!, w))) expect(yes(f, w), node.rule).toBe(true)
    node.children.forEach(visit)
  }
  visit(proof)
  return true
}

const setups: [string, Logic, Record<string, number>, boolean, number][] = [K3, LP].flatMap((l): typeof setups => [
  [`${l.id}, one one-place predicate`, l, { F: 1 }, false, 600],
  [`${l.id}, with identity`, l, { F: 1, G: 1 }, true, 800],
  [`${l.id}, with a relation`, l, { F: 1, R: 2 }, true, 600],
])
test.concurrent.each(setups)('%s: agrees with all small worlds, and every reason holds', async (_, logic, predicates, identity, total) => {
  const exact = Object.keys(predicates).length === 1
  const seen = { valid: 0, invalid: 0, unknown: 0, third: 0, proofs: 0 }
  for (let seed = 0; seed < total; seed++) {
    const request = randomArgument(seed, logic, predicates, ['a', 'b'], identity)
    const premises = request.premises.map((p) => p.formula)
    const refutes = (w: World) => premises.every((f) => yes(f, w)) && !yes(request.conclusion, w)
    const some = (values: Told[], size: number) => {
      for (const w of worlds(size, predicates, ['a', 'b'], values)) if (refutes(w)) return true
      return false
    }
    const result = solve(request, { ...LIMITS, ms: 400 })
    try {
      expect(matches(schema.$defs.response!, result, schema.$defs)).toBe(true)
      expect(result.status).not.toBe('error')
      seen[result.status as 'valid']++
      if (result.status === 'invalid') {
        expect(refutes(reported(result, logic))).toBe(true)
        if (Object.values(result.structure!.middle!.predicates).some((t) => t.length)) seen.third++
        if (result.warnings.includes('classically-valid')) expect(some([T, F], 2)).toBe(false)
      } else if (exact || result.status === 'valid') {
        // one predicate with three values tells at most three things apart, so three are enough
        expect(some([T, third(logic), F], exact ? 3 : 2)).toBe(false)
        if (result.status === 'valid' && checkProof(result.proof!, logic, predicates, premises)) seen.proofs++
      }
      if (exact) expect(result.status).not.toBe('unknown')
    } catch (cause) {
      const shown = [...premises, request.conclusion].map((f) => syntax.print(f, K3)).join(' ; ')
      throw new Error(`seed ${seed}: ${shown}: ${cause}`, { cause })
    }
  }
  expect(Math.min(seen.valid, seen.invalid, seen.proofs)).toBeGreaterThan(total / 12)
  expect(seen.third).toBeGreaterThan(5)
  expect(seen.unknown).toBeLessThan(total / 20)
}, 60_000)

test.each<[string, k3: boolean, lp: boolean]>([
  ['∀x(Hx → Mx) ; Hs ∴ Ms', true, false],
  ['∴ ∀x(Fx ∨ ¬Fx)', false, true],
  ['∴ ∀x x = x', true, true],
  ['∃x(Fx ∧ ¬Fx) ∴ Ga', true, false],
  ['a = b ; Fa ∴ Fb', true, true],
  ['a = b ; ¬a = b ∴ Fa', true, true],
  ['¬∀xFx ∴ ∃x¬Fx', true, true],
  ['∀xFx ∴ ∃xFx', true, true],
  ['∃x∀yRxy ∴ ∀y∃xRxy', true, true],
  ['∀x∃yFxy ; ∀x∃yGxy ; ∀x∀y(Fxy ∨ Gxy → ∀z(Fyz ∨ Gyz → Hxz)) ∴ ∀x∃yHxy', true, false],
])('%s', (text, k3, lp) => {
  const [before, after] = text.split('∴') as [string, string]
  for (const [logic, valid] of [[K3, k3], [LP, lp]] as const) {
    const { status, warnings } = solve(argument(logic, before.split(';').filter((s) => s.trim()).map(read), read(after)))
    expect(status, logic.id).toBe(valid ? 'valid' : 'invalid')
    if (!valid) expect(warnings).toContain('classically-valid')
  }
})
