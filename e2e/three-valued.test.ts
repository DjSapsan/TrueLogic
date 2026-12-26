import { expect, test } from 'vitest'
import { countermodel, NEW, page, type, verdict } from './app'

const flat = async (text: Promise<string>) => (await text).replace(/\s+/g, ' ').trim()
const use = (id: string) => page.getByLabel('Logic').selectOption(`${id}-propositional`)
const says = (text: string) => expect.poll(() => flat(verdict().innerText())).toBe(text)
const note = () => page.locator('.note').first().innerText()
const view = (name: string) => page.getByRole('button', { name, exact: false }).click()
const region = (name: string) => flat(page.getByRole('region', { name }).innerText())

test('excluded middle holds in LP and classically, not in K3', async () => {
  await type('p | ~p', 'Enter')
  await says('✓ valid')
  await use('lp')
  await says('✓ valid')
  expect(await page.locator('.laws .card').count()).toBe(3)
  await use('k3')
  await says('✗ invalid')
  expect(await note()).toContain('valid in classical logic')
  await expect.poll(countermodel).toBe('p=neither')
  expect(await page.locator('.laws').innerText()).toContain('None')
  await view('steps')
  expect(await region('steps')).toContain('neither true nor false')
  await view('truth table')
  expect(await page.locator('tr.bad').allInnerTexts()).toEqual(['N\tN\t✗'])
  await page.reload()
  await says('✗ invalid')
})

test('in LP a contradiction does not entail everything, and Explore says so', async () => {
  await use('lp')
  await type('q', NEW, 'p', 'Enter', '~p', 'Enter', 'Enter')
  await says('✗ invalid')
  await expect.poll(countermodel).toBe('p=both, q=false')
  await page.getByRole('button', { name: 'Explore', exact: true }).click()
  await expect.poll(() => flat(page.getByRole('group', { name: 'q', exact: true }).innerText())).toBe('q possible true false')
  await use('k3')
  await expect.poll(() => verdict().innerText()).toContain('contradictory premises')
})

test('a tableau in LP tells “not true” from “false”', async () => {
  await use('lp')
  await type('(p -> q) | (q -> p)', 'Enter')
  await says('✓ valid')
  await view('steps')
  expect(await region('steps')).toContain('(p → q) ∨ (q → p) — not true')
})

test('first-order: a predicate may have the third value of a thing', async () => {
  await page.getByLabel('Logic').selectOption('lp-first-order')
  await type('Mb', NEW, 'Ha', 'Enter', '∀x(Hx -> Mx)', 'Enter', '~Ha', 'Enter', 'a = b', 'Enter', 'Enter')
  await says('✗ invalid')
  expect(await note()).toContain('valid in classical logic')
  await expect.poll(countermodel).toContain('H both={')
  await page.getByLabel('Logic').selectOption('k3-first-order')
  await expect.poll(() => verdict().innerText()).toContain('contradictory premises')
})
