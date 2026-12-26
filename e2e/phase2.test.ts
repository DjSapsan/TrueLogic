import { expect, test } from 'vitest'
import { countermodel, NEW, page, type, verdict } from './app'

const view = (name: string) => page.getByRole('button', { name })
const steps = () => page.getByRole('region', { name: 'steps' })
const table = () => page.getByRole('region', { name: 'truth table' })
const flat = async (text: Promise<string>) => (await text).replace(/\s+/g, ' ').trim()
const argue = (conclusion: string, ...premises: string[]) =>
  premises.length ? type(conclusion, NEW, ...premises.flatMap((p) => [p, 'Enter']), 'Enter') : type(conclusion, 'Enter')

test('a valid argument is explained by named steps and a table', async () => {
  await argue('r', 'p -> q', 'q -> r', 'p')
  await view('steps').click()
  expect(await flat(steps().innerText())).toBe('▾ ∴ r modus ponens P2 q → r ▸ q')
  expect(await steps().getByRole('button').first().getAttribute('title')).toBe('modus ponens')
  await steps().getByRole('button', { name: 'q' }).click()
  expect(await flat(steps().innerText())).toBe('▾ ∴ r modus ponens P2 q → r ▾ q modus ponens P1 p → q P3 p')
  await view('truth table').click()
  expect(await table().locator('tbody tr').count()).toBe(8)
  expect(await table().locator('tr.good').allInnerTexts()).toEqual(['T\tT\tT\tT\tT\tT\tT\t✓'])
  expect(await table().locator('tr.bad').count()).toBe(0)
})

test('an invalid argument is explained by its countermodel, its row and the name of the fallacy', async () => {
  await argue('r', 'r -> w', 'w')
  await expect.poll(() => page.locator('.note').innerText()).toContain('affirming the consequent')
  await page.locator('.note').getByRole('button').click()
  expect(await page.locator('.note').innerText()).toContain('q may be true for another reason')
  await view('steps').click()
  await steps().getByRole('button', { name: 'P1' }).click()
  expect(await flat(steps().innerText())).toBe(
    'The premises are true, the conclusion is false: ▾ P1 r → w = true r = false w = true P2 w = true ∴ r = false',
  )
  await view('truth table').click()
  expect(await table().locator('tr.bad').allInnerTexts()).toEqual(['F\tT\tT\tT\tF\t✗'])
})

test('a law is explained by cases, contradictory premises by their clash', async () => {
  await argue('(p -> q) | (q -> p)')
  await view('steps').click()
  expect(await flat(steps().innerText())).toMatch(/Suppose .* 1\. ¬\(\(p → q\) ∨ \(q → p\)\).*✗ contradiction ← \d+, \d+$/)
  await type('Control+z')
  await argue('q', 'p', '~p')
  await expect.poll(() => verdict().innerText()).toContain('P1, P2 cannot all be true')
  expect(await flat(steps().innerText())).toBe('▾ ⊥ contradiction P1 p P2 ¬p')
})

test('needless premises and conclusions that are always true are pointed out', async () => {
  await argue('p', 'p', 'q')
  await expect.poll(() => page.locator('.note').innerText()).toContain('not needed: P2')
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await argue('p | ~p', 'q')
  await expect.poll(() => page.locator('.note').innerText()).toContain('the conclusion is always true')
})

test('larger tables are shown on request, very large ones not at all', async () => {
  await argue('p1 & p2 & p3 & p4 & p5 & p6 & p7')
  await view('truth table').click()
  expect(await table().locator('table').count()).toBe(0)
  await table().getByRole('button', { name: 'Show 128 rows' }).click()
  expect(await table().locator('tbody tr').count()).toBe(128)
  await argue(' & a & b & c & d')
  await expect.poll(countermodel).toContain('d=false')
  expect(await view('truth table').count()).toBe(0)
  expect(await view('steps').count()).toBe(1)
})
