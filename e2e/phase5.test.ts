import { expect, test } from 'vitest'
import { at, countermodel, NEW, page, rows, shows, type, verdict } from './app'

const click = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).click()
const flat = async (text: Promise<string>) => (await text).replace(/\s+/g, ' ').trim()
const says = (text: string) => expect.poll(() => flat(verdict().innerText())).toBe(text)
const all = async (selector: string) => Promise.all((await page.locator(selector).all()).map((el) => flat(el.innerText())))
/** What each statement is said to be. */
const values = (...expected: string[]) => expect.poll(() => all('.fact')).toEqual(expected.map((e) => `${e} true false`))
const consequences = (...expected: string[]) => expect.poll(() => all('.take:not(.guess)')).toEqual(expected)
const guesses = (...expected: string[]) => expect.poll(() => all('.guess')).toEqual(expected)
const set = (fact: string, value: 'true' | 'false') =>
  page.getByRole('group', { name: fact, exact: true }).getByRole('button', { name: value }).click()

test('from r→w alone: ¬w ∴ ¬r is listed, and a click builds it', async () => {
  await click('Explore')
  expect(await page.getByText('no statements yet').count()).toBe(1)
  await type(NEW, 'r -> w', 'Enter', 'Enter')
  await values('r possible', 'w possible')
  await consequences('¬w ∴ ¬r P1')
  await guesses()
  await page.locator('.take').click()
  await shows('r→w', '¬w', '¬r')
  await says('✓ valid')
  await values('r impossible', 'w assumed')
  await consequences('∴ ¬r P1, P2')
  await click('Undo')
  await shows('r→w', '[]')
})

test('setting a value adds a premise, shows what it forces, and unsets again', async () => {
  await click('Explore')
  await type('q', NEW, 'p -> q', 'Enter', 'Enter')
  await says('✗ invalid')
  await expect.poll(countermodel).toBe('p=false, q=false')
  await values('p possible', 'q possible')
  await set('p', 'true')
  await shows('p→q', 'p', 'q')
  await says('✓ valid')
  await values('p assumed', 'q forced')
  await set('p', 'false')
  await shows('p→q', '¬p', 'q')
  await values('p assumed', 'q possible')
  await set('q', 'false')
  await set('p', 'true')
  await shows('p→q', '¬q', 'p', 'q')
  await expect.poll(() => page.locator('.warn').first().innerText()).toContain('contradictory premises')
  await set('p', 'true')
  await set('q', 'false')
  await shows('p→q', 'q')
  await values('p possible', 'q possible')
})

test('guesses explain a premise and an unproven conclusion, and are labelled', async () => {
  await click('Explore')
  await type('r', NEW, 'r -> w', 'Enter', 's -> w', 'Enter', 'w', 'Enter', 'Enter')
  await says('✗ invalid')
  await expect.poll(countermodel).toBe('r=false, s=false, w=true')
  await guesses('r', 's', 'w → r')
  expect(await page.getByText('not deductively valid').count()).toBe(1)
  expect(await page.getByText('w, perhaps because').count()).toBe(1)
  expect(await page.getByText('∴ r would follow with').count()).toBe(1)
  await page.locator('.guess').nth(2).click()
  await shows('r→w', 's→w', 'w', 'w→r', 'r')
  await says('✓ valid')
  await expect.poll(() => page.getByText('∴ r would follow with').count()).toBe(0)
})

test('an unfinished premise stops the search; an empty one does not', async () => {
  await click('Explore')
  await type(NEW, 'p -> q', 'Enter')
  await consequences('¬q ∴ ¬p P1')
  await type('q &')
  await expect.poll(() => page.getByText('A premise is unfinished.').count()).toBe(1)
  await consequences()
  await at(1).fill('q')
  await values('p possible', 'q assumed')
})

test('a long search is cut short and does not hold up the verdict', async () => {
  await page.getByLabel('Logic').selectOption('classical-first-order')
  await click('Explore')
  await at(0).click()
  // true only in infinite worlds
  await type(NEW, '∀x¬Rxx', 'Enter', '∀x∀y∀z(Rxy & Ryz → Rxz)', 'Enter', '∀x∃yRxy', 'Enter', 'Enter', 'Raa', 'Enter')
  await says('…')
  await expect.poll(() => flat(verdict().innerText()), { timeout: 5000 }).toBe('? unknown out of time')
  await expect.poll(() => page.getByText('Not everything could be checked in time.').count(), { timeout: 9000 }).toBe(1)
  await values('R(a, a) impossible')
  await click('Clear')
  await type(NEW, 'p -> q', 'Enter')
  await consequences('¬q ∴ ¬p P1')
})

test('a finished search stays finished', async () => {
  await page.addInitScript(() => {
    const { postMessage } = Worker.prototype
    Worker.prototype.postMessage = function (...args: unknown[]) {
      document.documentElement.dataset.asked = `${Number(document.documentElement.dataset.asked ?? 0) + 1}`
      postMessage.apply(this, args as [unknown])
    }
  })
  await page.reload()
  await type(NEW, 'p -> q', 'Enter')
  await click('Explore')
  await consequences('¬q ∴ ¬p P1')
  const asked = () => page.locator('html').getAttribute('data-asked')
  await page.waitForTimeout(300)
  const before = await asked()
  expect(Number(before)).toBeGreaterThan(3)
  await page.waitForTimeout(300)
  expect(await asked()).toBe(before)
})
