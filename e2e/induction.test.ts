import { expect, test } from 'vitest'
import { NEW, page, type, verdict } from './app'

const flat = async (text: Promise<string>) => (await text).replace(/\s+/g, ' ').trim()
const body = () => flat(page.locator('.blocks .body').innerText())
const measure = (name: string) => flat(page.getByRole('group', { name }).innerText())
const click = (name: string) => page.getByRole('button', { name, exact: true }).click()

test('black ravens make the next one more probably black, unless cases teach nothing', async () => {
  await click('Induction')
  expect(await body()).toContain('A conclusion is needed.')
  await page.getByRole('button', { name: 'Load' }).click()
  await page.getByRole('button', { name: 'Ravens' }).click()
  await expect.poll(() => verdict().innerText()).toContain('✗ invalid')
  await expect.poll(() => measure('if cases teach (m*)')).toMatch(/before the premises 50% 1\/2 given the premises 80% 4\/5 ↑/)
  expect(await measure('if cases teach nothing')).toMatch(/before the premises 50% 1\/2 given the premises 50% 1\/2 =/)
  expect(await body()).toContain('not deductively valid')
})

test('a law about everything depends on how many things there are', async () => {
  await click('Induction')
  await page.getByLabel('Logic').selectOption('classical-first-order')
  await page.locator('[data-path]').last().focus()
  await type('∀xFx', NEW, 'Fa', 'Enter', 'Enter')
  await expect.poll(() => measure('(m*)')).toMatch(/8\.3% 1\/12 given the premises 16\.7% 1\/6/)
  await page.getByLabel('things without a name').fill('0')
  await expect.poll(() => measure('(m*)')).toMatch(/given the premises 100%/)
  expect(await body()).toContain('not deductively valid')
  await page.getByLabel('things without a name').fill('9999')
  await expect.poll(() => measure('(m*)')).toMatch(/given the premises 0\.2%/)
})

test('statements have probabilities that can be set, and proof is told from support', async () => {
  await click('Induction')
  await type('p', NEW, 'p | q', 'Enter', 'Enter')
  await expect.poll(body).toMatch(/not deductively valid ∴ p before the premises 50% 1\/2 given the premises 66\.7% 2\/3 ↑/)
  await page.getByLabel('probability of p, %').fill('10')
  await expect.poll(body).toMatch(/10% 1\/10 given the premises 18\.2% 2\/11 ↑/)
  await click('Blocks')
  await click('Induction')
  expect(await page.getByLabel('probability of p, %').inputValue()).toBe('10')
  await page.locator('.add.premise').click()
  await type('~q', 'Enter', 'Enter')
  await expect.poll(body).toMatch(/— deductively valid before the premises 10% 1\/10 given the premises 100%/)
  expect(await body()).not.toContain('not deductively valid')
  await page.getByLabel('Logic').selectOption('lp-propositional')
  await expect.poll(body).toContain('Only for classical logic.')
})
