import { readFile } from 'node:fs/promises'
import { expect, test } from 'vitest'
import { at, NEW, page, shows, type, verdict } from './app'

const click = (name: string | RegExp) => page.getByRole('button', { name, exact: true }).click()
const menu = () => page.locator('.menu .item')
const saveAs = async (name: string) => {
  await click('Export')
  await click('Save as…')
  await page.getByLabel('name', { exact: true }).fill(name)
  await page.keyboard.press('Enter')
  await expect.poll(() => page.locator('.done').innerText()).toBe('saved ✓')
}

test('examples load, and undo brings the old argument back', async () => {
  await type('s', 'Enter')
  await click('Load')
  const socrates = page.getByRole('button', { name: 'Socrates' })
  expect(await socrates.innerText()).toBe('Socrates')
  expect(await socrates.getAttribute('title')).toBe('H: is a man, M: is mortal, s: Socrates')
  await socrates.click()
  await shows('∀x(H(x)→M(x))', 'H(s)', 'M(s)')
  await expect.poll(() => verdict().innerText()).toBe('✓ valid')
  expect(await page.locator('.field.target').count()).toBe(1)
  await type('Control+z')
  await shows('s')
  for (const name of ['affirming the consequent', 'denying the antecedent', 'affirming a disjunct']) {
    await click('Load')
    await page.getByRole('button', { name: new RegExp(`^${name}`) }).click()
    await expect.poll(() => page.locator('.note').allInnerTexts()).toEqual([expect.stringContaining(name)])
  }
})

test('nothing sticks out of narrow screens', async () => {
  for (const width of [320, 768]) {
    await page.setViewportSize({ width, height: 740 })
    await click('Load')
    const box = (await page.locator('.menu').boundingBox())!
    expect(box.x).toBeGreaterThanOrEqual(0)
    expect(box.x + box.width).toBeLessThanOrEqual(width)
    await click('Socrates')
    await expect.poll(() => verdict().innerText()).toBe('✓ valid')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width)
  }
})

test('save, save as, and the five latest in the menu', async () => {
  expect(await page.getByRole('button', { name: 'Export' }).isDisabled()).toBe(true)
  await type('p', 'Enter')
  for (const n of [1, 2, 3, 4, 5, 6]) await saveAs(`case ${n}`)
  await type('&q', 'Enter')
  await click('Export')
  await page.getByRole('button', { name: 'Save case 6' }).click()
  await page.reload()
  await click('Load')
  expect(await menu().allInnerTexts()).toEqual(['case 6', 'case 5', 'case 4', 'case 3', 'case 2', '▸ examples'])
  await click('case 5')
  await shows('p')
  await click('Load')
  await click('case 6')
  await shows('p∧q')
  await click('Clear')
  await type('r', 'Enter')
  await click('Export')
  expect(await menu().first().innerText()).toBe('Save')
  await click('Save as…')
  await page.getByLabel('name', { exact: true }).fill('case 1')
  expect(await page.getByRole('button', { name: 'Replace' }).count()).toBe(1)
})

test('the whole list: search, delete in two steps, one file out and in', async () => {
  await type('p -> q', NEW, 'p', 'Enter', 'Enter')
  await saveAs('<b>one</b>')
  await saveAs('two')
  await click('Load')
  await click('Load…')
  const list = page.locator('dialog .name')
  await expect.poll(() => list.count()).toBe(2)
  const [file] = await Promise.all([page.waitForEvent('download'), click('Save all to a file')])
  const path = await file.path()
  expect(JSON.parse(await readFile(path, 'utf8')).items).toHaveLength(2)
  await page.getByLabel('search').fill('ONE')
  await expect.poll(() => list.count()).toBe(1)
  await click('Delete: <b>one</b>')
  expect(await list.count()).toBe(1)
  await click('Delete')
  await expect.poll(() => list.count()).toBe(0)
  await page.getByLabel('search').fill('')
  await page.getByLabel('Open a file…').setInputFiles({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"v":1}') })
  await expect.poll(() => page.locator('dialog [role=alert]').innerText()).toBe('cannot be read')
  await page.getByLabel('Open a file…').setInputFiles(path)
  await expect.poll(() => list.count()).toBe(2)
  await list.filter({ hasText: 'one' }).click()
  await shows('p', 'p→q')
  expect(await page.locator('dialog').count()).toBe(0)
})

test('a code goes out and back in; rubbish is refused', async () => {
  await type('(p', NEW)
  await at(0).fill('(p -> q) & ')
  await click('Export')
  await click('Copy as code (base64)')
  const code = await page.getByLabel('paste a code here').inputValue()
  expect(code).toMatch(/^[A-Za-z0-9+/=]+$/)
  await page.keyboard.press('Escape')
  await click('Clear')
  await shows('[]')
  await click('Load')
  await click('Paste')
  const field = page.getByLabel('paste a code here')
  for (const bad of ['hello', btoa('{"v":1,"rows":[{"op":"xor"}]}')]) {
    await field.fill(bad)
    await expect.poll(() => page.locator('.menu [role=alert]').innerText()).toBe('cannot be read')
  }
  await shows('[]')
  await field.fill(` ${code}\n`)
  await expect.poll(() => page.locator('.menu').count()).toBe(0)
  await shows('[(p -> q) & ]')
})
