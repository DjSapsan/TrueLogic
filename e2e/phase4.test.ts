import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { at, countermodel, drag, NEW, page, rows, shows, tile, type, verdict } from './app'

const button = (name: string | RegExp) => page.getByRole('button', { name, exact: true })
const click = (name: string | RegExp) => button(name).click()
const region = (name: string) => page.getByRole('region', { name })
const flat = async (text: Promise<string>) => (await text).replace(/\s+/g, ' ').trim()
const says = (text: string) => expect.poll(() => flat(verdict().innerText())).toBe(text)
const firstOrder = () => page.getByLabel('Logic').selectOption('classical-first-order')
const load = async (name: string) => {
  await click('Load')
  await click(name)
}
const reads = (...lines: string[]) => expect.poll(() => region('in words').locator('p').allInnerTexts()).toEqual(lines)
const drop = (label: string) => page.getByLabel(label, { exact: true }).click()
const saveAs = async (label: string, name: string) => {
  await drop(label)
  await click('+ Save new')
  await page.getByLabel('name', { exact: true }).fill(name)
  await page.keyboard.press('Enter')
}
const pick = async (label: string, name: string) => {
  await drop(label)
  await click(name)
}
const theorem = () => page.locator('.theorem .take')
const caption = () => flat(page.locator('.theorem .name').innerText())
const act = async (row: number, name: string) => {
  await rows().nth(row).hover()
  await rows().nth(row).getByRole('button', { name }).click()
}
const axiom = () => page.getByRole('button', { name: '+ axiom', exact: true })
const under = () => page.locator('.used').innerText()
const keep = () => page.getByRole('button', { name: '☆ keep as theorem' })
const title = () => flat(page.locator('.title').innerText())
const chosen = () => flat(page.getByLabel('Theory', { exact: true }).and(page.locator('.current')).innerText())
const openTheory = async () => {
  await page.locator('.tabs').getByRole('button', { name: 'Theory' }).click()
  await page.locator('.shelf .current').click()
}
const labels = () => page.locator('.handle').allInnerTexts()

test('Socrates reads as ordinary text, in both languages', async () => {
  await load('Socrates')
  await says('✓ valid')
  await click(/in words/)
  await reads('All men are mortal.', 'Socrates is a man.', 'Therefore, Socrates is mortal.')
  expect(await region('in words').locator('hr').count()).toBe(0)
  await click('Names')
  await shows('∀x(Man(x)→Mortal(x))', 'Man(Socrates)', 'Mortal(Socrates)')
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByLabel('Language').selectOption('uk')
  await expect.poll(() => page.getByRole('region', { name: 'словами' }).locator('p').allInnerTexts()).toEqual([
    'Усі люди смертні.',
    'Сократ є людиною.',
    'Отже, Сократ є смертним.',
  ])
})

test('names never change a verdict, whatever is done to them', async () => {
  await load('Socrates')
  await says('✓ valid')
  await click('Dictionary')
  await page.evaluate(() => {
    const { postMessage } = Worker.prototype
    Worker.prototype.postMessage = function (...args: unknown[]) {
      document.body.dataset.asked = 'yes'
      postMessage.apply(this, args as Parameters<typeof postMessage>)
    }
  })
  const asked = () => page.evaluate(() => document.body.dataset.asked)
  await page.getByLabel('name of M').fill('¬')
  await page.getByLabel('name of H').fill('Mortal')
  await page.getByLabel('name of s').fill('')
  expect(await page.getByLabel('name of s').inputValue()).toBe('')
  await click('Names')
  // without an English name the Ukrainian one is shown
  await shows('∀x(Mortal(x)→¬(x))', 'Mortal(Сократ)', '¬(Сократ)')
  await pick('Dictionary', 'starter')
  await shows('∀x(Man(x)→Mortal(x))', 'Man(Socrates)', 'Mortal(Socrates)')
  await pick('Dictionary', 'none')
  await shows('∀x(H(x)→M(x))', 'H(s)', 'M(s)')
  await says('✓ valid')
  await click('Undo')
  await shows('∀x(Man(x)→Mortal(x))', 'Man(Socrates)', 'Mortal(Socrates)')
  expect(await asked()).toBeUndefined()
  await click('Clear conclusion')
  await type('Hs', 'Enter')
  await expect.poll(asked).toBe('yes')
})

test('a dictionary is made, exported, deleted and imported', async () => {
  await type('r -> w', 'Enter')
  await click('Dictionary')
  await page.getByLabel('name of r').fill('it rains')
  await page.getByLabel('name of w').fill('it is wet')
  await saveAs('Dictionary', 'Weather')
  await click('Names')
  await shows('it rains→it is wet')
  await click(/steps/)
  expect(await region('steps').innerText()).toContain('“it rains” → “it is wet”')
  await page.reload()
  await shows('it rains→it is wet')
  await click('Dictionary')
  await drop('Dictionary')
  const [file] = await Promise.all([page.waitForEvent('download'), click('Export all')])
  const path = await file.path()
  expect(JSON.parse(await readFile(path, 'utf8')).items[0].names.atom.r).toEqual({ en: { name: 'it rains' } })
  await click('Delete: Weather')
  await click('Delete: Weather')
  const list = () => page.locator('.drop .line .item:first-child').allInnerTexts()
  await expect.poll(list).toEqual([])
  expect(await page.getByLabel('Dictionary', { exact: true }).innerText()).toContain('not saved')
  await page.getByLabel('Import…').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{}') })
  await expect.poll(() => page.locator('.shelf [role=alert]').innerText()).toBe('cannot be read')
  await page.getByLabel('Import…').setInputFiles(path)
  await expect.poll(list).toEqual(['Weather'])
  await click('Clear')
  await type('w', 'Enter')
  await pick('Dictionary', 'Weather')
  await shows('it is wet')
})

test('a ready-made theory is chosen, used and named in the verdict', async () => {
  expect(await page.locator('.centre .shelf').count()).toBe(0)
  await openTheory()
  await expect.poll(chosen).toBe('none ▾')
  await click('Order')
  await expect.poll(chosen).toBe('Order ▾')
  await expect.poll(title).toBe('Theory: Order axioms: 2 ▾')
  await expect.poll(() => page.locator('.axiom p').allInnerTexts()).toEqual([
    'For every x, x is not older than x.',
    'For every x, y, z, if x is older than y and y is older than z, then x is older than z.',
  ])
  expect(await page.locator('.axiom .name').evaluateAll((all) => all.map((e) => (e as HTMLInputElement).value))).toEqual(['Irreflexivity', 'Transitivity'])

  // folded, the axioms still count
  await click('axioms: 2 ▾')
  expect(await labels()).toEqual([])
  await type(NEW, 'Oab', 'Enter', 'Obc', 'Enter', 'Enter', 'Oac', 'Enter')
  await says('✓ valid')
  await expect.poll(under).toBe('uses P1, P2, Transitivity')
  await click(/in words/)
  const parts = () => region('in words').locator('p, hr').evaluateAll((all) => all.map((e) => e.textContent || '—'))
  await expect.poll(parts).toEqual([
    'For every x, x is not older than x.',
    'For every x, y, z, if x is older than y and y is older than z, then x is older than z.',
    '—',
    'a is older than b.',
    'b is older than c.',
    'Therefore, a is older than c.',
  ])
  expect(await page.locator('.note').count()).toBe(0)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('ArrowUp')
  expect(await labels()).toEqual(['P1', 'P2'])

  // the row above is a folded axiom: dragging and deleting do not reach it
  await drag(page.locator('.handle').nth(1), page.locator('.title'))
  await shows('O(b,c)', 'O(a,b)', 'O(a,c)')
  await page.reload()
  await says('✓ valid')
  await expect.poll(title).toBe('Theory: Order axioms: 2 ▸')
  await click('axioms: 2 ▸')
  expect(await labels()).toEqual(['A1', 'A2', 'P1', 'P2'])

  // another theory takes its place, and names in the other language
  await openTheory()
  await click('Points and lines')
  await click('axioms: 3 ▾')
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByLabel('Language').selectOption('uk')
  await click('аксіом: 3 ▸')
  expect(await page.locator('.axiom .name').first().inputValue()).toBe('Пряма через дві точки')
})

test('theorems are proven from a theory and checked again when it changes', async () => {
  await firstOrder()
  await axiom().click()
  await type('∀x¬Rxx', 'Enter', '∀x∀y∀z(Rxy & Ryz → Rxz)', 'Enter', 'Enter', '∀x∀y(Rxy → ¬Ryx)', 'Enter')
  await says('✓ valid')
  expect(await labels()).toEqual(['A1', 'A2'])
  await page.evaluate(() => {
    const { postMessage } = Worker.prototype
    Worker.prototype.postMessage = function (...args: unknown[]) {
      document.body.dataset.asked = 'yes'
      postMessage.apply(this, args as Parameters<typeof postMessage>)
    }
  })
  await page.getByLabel('name of the axiom: A1').fill('No loops')
  await expect.poll(under).toContain('uses No loops, A2')
  expect(await page.evaluate(() => document.body.dataset.asked)).toBeUndefined()

  // a theorem of a theory without a name asks for one
  await expect.poll(title).toBe('Theory axioms: 2 ▾')
  await keep().click()
  await type('Order 2', 'Enter')
  await expect.poll(title).toBe('Theory: Order 2 axioms: 2 ▾')
  await expect.poll(caption).toBe('✓ from No loops, A2')
  await expect.poll(under).toContain('★ theorem')

  // an axiom is taken away, then comes back
  await act(0, 'Remove')
  await expect.poll(caption).toBe('✗ no longer follows')
  await says('✗ invalid')
  await expect.poll(countermodel).toBe('domain={d1}, R={(d1, d1)}')
  await click('Undo')
  await expect.poll(caption).toContain('✓')

  // the axioms stay for the next argument; a conclusion that needs more is no theorem
  await click('Clear conclusion')
  await at(2).fill('¬Rba')
  await type('Enter', NEW, 'Rab', 'Enter', 'Enter')
  await says('✓ valid')
  expect(await labels()).toEqual(['A1', 'A2', 'P1'])
  await expect.poll(under).toBe('uses P1, No loops, A2')

  await page.reload()
  await openTheory()
  await click('none')
  await shows('R(a,b)', '¬R(b,a)')
  await expect.poll(chosen).toBe('none ▾')
  await openTheory()
  await click('Order 2')
  await shows('∀x¬R(x,x)', '∀x∀y∀z(R(x,y)∧R(y,z)→R(x,z))', 'R(a,b)', '¬R(b,a)')

  // the theorem is a block below the axioms
  await expect.poll(caption).toBe('✓ from No loops, A2')
  await drag(theorem().locator('.block').first(), page.locator('[data-new]'))
  expect(await labels()).toEqual(['A1', 'A2', 'P1', 'P2'])
})

test('a theory goes out to a file and back, and a false theorem in it is found out', async () => {
  await axiom().click()
  await type('p -> q', 'Enter', 'Enter')
  await openTheory()
  await click('+ Save new')
  await page.getByLabel('name', { exact: true }).fill('T')
  await page.keyboard.press('Enter')
  await openTheory()
  const [file] = await Promise.all([page.waitForEvent('download'), click('Export all')])
  const data = JSON.parse(await readFile(await file.path(), 'utf8'))
  data.items[0].name = 'Forged'
  data.items[0].theorems = [{ formula: { op: 'atom', name: 'q' }, used: data.items[0].axioms }]
  await page.getByLabel('Import…').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(data)) })
  await click('Forged')
  await expect.poll(caption).toBe('✗ no longer follows')
})

test('blocks are dropped into the axioms, and an unfinished axiom cannot be hidden', async () => {
  await type(NEW, 'p', 'Enter')
  await drag(at(0), axiom())
  expect(await labels()).toEqual(['A1', 'P1', 'P2'])
  await shows('p', 'p', '[]', '[]')
  await axiom().click()
  const fold = page.getByRole('button', { name: /^axioms: 2/ })
  expect(await fold.isDisabled()).toBe(true)
  await type('q', 'Enter', 'Enter')
  await fold.click()
  expect(await labels()).toEqual(['P1', 'P2'])
})

test('overwriting a saved dictionary takes two clicks', async () => {
  await type('r', 'Enter')
  await click('Dictionary')
  await page.getByLabel('name of r').fill('it rains')
  await saveAs('Dictionary', 'Weather')
  await page.getByLabel('name of r').fill('it roars')
  const stored = () => page.evaluate(() => JSON.parse(localStorage.getItem('truelogic.dictionaries')!).items[0].names.atom.r.en.name)
  await drop('Dictionary')
  await click('Save “Weather”')
  expect(await stored()).toBe('it rains')
  await click('Replace “Weather”')
  await expect.poll(stored).toBe('it roars')
})

test('on a phone the theory opens within the screen', async () => {
  await page.setViewportSize({ width: 360, height: 740 })
  const inside = async () => {
    const box = (await page.locator('.drop').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(360)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
  }
  await openTheory()
  await inside()
  await click('Points and lines')
  await openTheory()
  await inside()
})

test('a first-order theorem stays out of a propositional argument', async () => {
  await firstOrder()
  await axiom().click()
  await type('p', 'Enter', 'Enter', 'Fa | ~Fa', 'Enter')
  await keep().click()
  await type('T', 'Enter')
  await expect.poll(caption).toBe('✓ from no axioms')
  await click('Clear conclusion')
  await page.getByLabel('Logic').selectOption('classical-propositional')
  await expect.poll(caption).toBe('needs first-order logic')
  expect(await theorem().isDisabled()).toBe(true)
  await drag(theorem(), page.locator('[data-new]'))
  await shows('p', '[]')
  await firstOrder()
  await theorem().click()
  await shows('p', 'F(a)∨¬F(a)')
})
