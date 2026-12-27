import { expect, test } from 'vitest'
import { at, NEW, page, rows, shows, type, verdict } from './app'

const click = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).click()
const tab = (name: string) => page.locator('.tabs').getByRole('button', { name }).click()
const flat = async (text: Promise<string>) => (await text).replace(/\s+/g, ' ').trim()
const body = () => flat(page.locator('.blocks .body').innerText())
const shelf = () => page.locator('.shelf .current')
const use = (id: string) => page.getByLabel('Logic').selectOption(id)
const atom = (name: string) => ({ op: 'atom', name })
const nested = (depth: number) => '{"op":"not","args":['.repeat(depth) + '{"op":"atom","name":"q"}' + ']}'.repeat(depth)
/** A file with one theory. */
const file = (name: string, theorems: string) =>
  `{"v":1,"items":[{"name":"${name}","at":1,"logic":"classical-propositional","axioms":[{"op":"atom","name":"p"}],"names":{},"theorems":[${theorems}]}]}`
const load = (json: string) => page.getByLabel('Import…').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(json) })

test('a consequence that is also a premise turned round is listed once', async () => {
  await use('classical-first-order')
  await at(0).click()
  await type(NEW, '∀x(Hx → ¬Fx)', 'Enter', '∀x(Fx → Gx)', 'Enter', '∀x(Hx → ¬Gx)', 'Enter')
  await click('Explore')
  await expect.poll(() => page.locator('.take:not(.guess)').count()).toBe(3)
  expect(await page.getByText('∴ ∀x (F(x) → ¬H(x))').count()).toBe(1)
})

test('a theory with theorems that cannot be shown opens without them, from a file and from storage', async () => {
  const p = `{"formula":${JSON.stringify(atom('p'))},"used":[]}`
  const bad = `${p},${p},{"formula":${nested(300)},"used":[]}`
  await page.evaluate((json) => localStorage.setItem('truelogic.theories', json), file('Stored', bad))
  await page.reload()
  await tab('Theory')
  await shelf().click()
  await load(file(' ', ''))
  await expect.poll(() => page.locator('.shelf [role=alert]').innerText()).toBe('cannot be read')
  await load(file('Imported', bad))
  for (const name of ['Imported', 'Stored']) {
    await click(name)
    await expect.poll(() => page.locator('.theorem .name').allInnerTexts()).toEqual(['✓ from A1'])
    await shelf().click()
  }
})

test('a dictionary is no longer open once its names are gone', async () => {
  await type('r', 'Enter')
  await click('Dictionary')
  await page.getByLabel('name of r').fill('it rains')
  await shelf().click()
  await click('+ Save new')
  await page.getByLabel('name', { exact: true }).fill('Weather')
  await page.keyboard.press('Enter')
  await page.getByLabel('name of r').fill('it pours')
  await page.reload()
  await click('Dictionary')
  await expect.poll(() => flat(shelf().innerText())).toBe('Weather not saved ▾')
  await click('Clear')
  await expect.poll(() => flat(shelf().innerText())).toBe('none ▾')
  await click('Undo')
  await expect.poll(() => flat(shelf().innerText())).toBe('Weather not saved ▾')
  await click('Load')
  await click('Socrates')
  await expect.poll(() => flat(shelf().innerText())).not.toContain('Weather')
  await shelf().click()
  expect(await page.getByRole('button', { name: /^Save “/ }).count()).toBe(0)
})

test('a theory that the logic of the argument does not allow says so', async () => {
  await use('modal-k')
  await at(0).click()
  await type('[]p', 'Enter')
  await tab('Theory')
  await shelf().click()
  await click('Order')
  const refused = () => page.locator('.blocks [role=alert]').allInnerTexts()
  await expect.poll(refused).toEqual([expect.stringContaining('Not opened')])
  await shows('□p')
  await click('Clear')
  await expect.poll(refused).toEqual([])
  await shelf().click()
  await click('Order')
  await expect.poll(() => rows().count()).toBe(3)
  expect(await refused()).toEqual([])
})

test('a conclusion that makes no sense is left out of the panels', async () => {
  await use('classical-first-order')
  await at(0).click()
  await type(NEW, 'Fa', 'Enter', '∀x(Fx → Gx)', 'Enter', 'Enter')
  for (const wrong of ['Fx', 'Fab']) {
    await at(2).click()
    await click('Clear conclusion').catch(() => {})
    await type(wrong, 'Enter')
    await expect.poll(() => verdict().innerText()).toBe('')
    expect(await page.getByRole('button', { name: 'Induction', exact: true }).isDisabled()).toBe(true)
    await click('Explore')
    await expect.poll(body).toContain('G(a) forced')
    await expect.poll(body).toContain('∴ G(a)')
    await page.waitForTimeout(300)
    expect(await body()).not.toMatch(/in time|unknown|F\(a, /)
  }
})

test('a relation named after a kind of thing takes a verb of its own', async () => {
  await use('classical-first-order')
  await at(0).click()
  await type('Hab', 'Enter')
  await click('Dictionary')
  await shelf().click()
  await click('starter')
  await click(/in words/)
  const words = () => page.getByRole('region', { name: 'in words' }).locator('p').allInnerTexts()
  await expect.poll(words).toEqual(['Man(a, b).'])
  await page.locator('li').filter({ has: page.getByLabel('name of H') }).locator('summary').click()
  await page.getByLabel('H: after “Socrates …”').fill('loves')
  await expect.poll(words).toEqual(['a loves b.'])
})
