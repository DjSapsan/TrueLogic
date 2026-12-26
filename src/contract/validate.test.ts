import { expect, test } from 'vitest'
import { fault, isRequest, matches, schema, type Formula, type Response } from '.'

const p: Formula = { op: 'atom', name: 'p' }
const q: Formula = { op: 'atom', name: 'q1' }
const request = {
  v: 1,
  id: '1',
  logic: 'any',
  premises: [{ id: 'a', formula: { op: 'imp', args: [p, { op: 'not', args: [q] }] } }],
  conclusion: { op: 'top' },
}

test('accepts a request', () => {
  expect(isRequest(request)).toBe(true)
  expect(isRequest(JSON.parse(JSON.stringify(request)))).toBe(true)
  expect(isRequest({ ...request, premises: [] })).toBe(true)
})

test.each<[string, unknown]>([
  ['null', null],
  ['text', 'p'],
  ['array', [request]],
  ['other version', { ...request, v: 2 }],
  ['missing key', { ...request, conclusion: undefined }],
  ['extra key', { ...request, extra: 1 }],
  ['own __proto__ key', JSON.parse('{"__proto__":{},' + JSON.stringify(request).slice(1))],
  ['premises not a list', { ...request, premises: {} }],
  ['numeric id', { ...request, id: 1 }],
])('rejects a request: %s', (_, value) => expect(isRequest(value)).toBe(false))

test.each<[string, unknown]>([
  ['null', null],
  ['undefined', undefined],
  ['no op', {}],
  ['unknown op', { op: 'xor', args: [p, q] }],
  ['inherited op', { op: 'toString' }],
  ['uppercase atom', { op: 'atom', name: 'P' }],
  ['atom name with a line break', { op: 'atom', name: 'p\n' }],
  ['atom name that is not text', { op: 'atom', name: ['p'] }],
  ['one operand', { op: 'and', args: [p] }],
  ['three operands', { op: 'and', args: [p, p, p] }],
  ['empty slot', { op: 'and', args: [p, null] }],
  ['operands not a list', { op: 'not', args: { 0: p, length: 1 } }],
  ['bad operand', { op: 'not', args: [{ op: 'atom', name: '<b>' }] }],
  ['extra key', { op: 'top', args: [] }],
])('rejects a formula: %s', (_, conclusion) => expect(isRequest({ ...request, conclusion })).toBe(false))

test('checks terms, predicates and quantifiers', () => {
  const x = { op: 'var', name: 'x' }
  const is = (conclusion: unknown) => isRequest({ ...request, conclusion })
  const Fx = { op: 'pred', name: 'F', args: [x] }
  expect(is({ op: 'forall', args: [x, Fx] })).toBe(true)
  expect(is({ op: 'eq', args: [x, { op: 'const', name: 'a' }] })).toBe(true)
  for (const bad of [
    x,
    { op: 'forall', args: [Fx, x] },
    { op: 'forall', args: [{ op: 'const', name: 'a' }, Fx] },
    { op: 'not', args: [x] },
    { op: 'pred', name: 'F', args: [] },
    { op: 'pred', name: 'f', args: [x] },
    { op: 'pred', name: 'F', args: [p] },
    { op: 'eq', args: [{ op: 'var', name: 'a' }, x] },
  ])
    expect(is(bad)).toBe(false)
})

test('finds free variables and changing numbers of places', () => {
  const x = { op: 'var', name: 'x' } as const
  const F = (...args: (typeof x)[]): Formula => ({ op: 'pred', name: 'F', args })
  const all = (body: Formula): Formula => ({ op: 'forall', args: [x, body] })
  expect(fault([all(F(x)), p])).toBeUndefined()
  expect(fault([p, { op: 'imp', args: [all(F(x)), F(x)] }])).toEqual({ code: 'free', name: 'x', at: 1 })
  expect(fault([all(F(x)), all(F(x, x))])).toEqual({ code: 'arity', name: 'F', at: 1 })
})

test('survives very deep nesting', () => {
  let conclusion: unknown = p
  for (let i = 0; i < 200_000; i++) conclusion = { op: 'not', args: [conclusion] }
  expect(isRequest({ ...request, conclusion })).toBe(true)
})

test('describes a response', () => {
  const response: Response = {
    v: 1,
    id: '1',
    status: 'invalid',
    countermodel: { p: false },
    warnings: [],
    proof: { rule: 'r', formulas: [p], from: ['a'], closed: false, children: [] },
  }
  const is = (v: unknown) => matches(schema.$defs.response!, v, schema.$defs)
  expect(is(response)).toBe(true)
  expect(is({ ...response, status: 'maybe' })).toBe(false)
  expect(is({ ...response, countermodel: { p: 1 } })).toBe(false)
})
