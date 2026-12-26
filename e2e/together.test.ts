import { expect, test } from 'vitest'
import { NEW, page, type, verdict } from './app'

const use = (id: string) => page.getByLabel('Logic').selectOption(id)
const says = (text: string) => expect.poll(async () => (await verdict().innerText()).trim()).toBe(text)

test('a defined connective works in modal and intuitionistic logic', async () => {
  await page.getByRole('button', { name: 'exclusive disjunction', exact: true }).click()
  await type('~q', NEW, 'p ⊕ q', 'Enter', 'p', 'Enter', 'Enter')
  await says('✓ valid')
  for (const id of ['modal-k', 'intuitionistic-propositional']) {
    await use(id)
    await says('✓ valid')
  }
})

test('intuitionistic proofs do without double negation elimination', async () => {
  await use('intuitionistic-propositional')
  await type('p', NEW, '~~p', 'Enter', 'Enter')
  await says('✗ invalid')
  await page.getByRole('button', { name: 'Proof', exact: true }).click()
  const steps = () => page.getByRole('region', { name: 'Next step' }).innerText()
  await page.getByRole('button', { name: /^Line 1:/ }).click()
  await expect.poll(steps).toContain('disjunction introduction')
  expect(await steps()).not.toContain('double negation')
  await use('classical-propositional')
  await expect.poll(steps).toContain('double negation')
})
