import type { Locator } from 'playwright-core'
import { expect, test } from 'vitest'
import { NEW, at, countermodel, drag, formulas, middle, open, page, rows, shows, tile, type, verdict } from './app'

test('p→q, p ∴ q is valid: by typing only, kept on reload', async () => {
  await shows('[]')
  await type(NEW, 'p -> q', 'Enter', 'p', 'Enter', 'Enter')
  expect(await verdict().innerText()).toBe('')
  await type('q')
  await expect.poll(() => verdict().innerText()).toBe('✓ valid')
  await page.reload()
  await shows('p→q', 'p', 'q')
  await expect.poll(() => verdict().innerText()).toBe('✓ valid')
})

test('r→w, w ∴ r is invalid: by typing only, kept on reload', async () => {
  await type('r', NEW, 'r->w', 'Enter', 'w', 'Enter', 'Enter')
  await expect.poll(() => verdict().innerText()).toBe('✗ invalid')
  await expect.poll(countermodel).toBe('r=false, w=true')
  await page.reload()
  await shows('r→w', 'w', 'r')
  await expect.poll(() => verdict().innerText()).toBe('✗ invalid')
  await expect.poll(countermodel).toBe('r=false, w=true')
})

test.each([
  ['p', 'q', 'p', 'q', /^✓ valid$/],
  ['r', 'w', 'w', 'r', /^✗ invalid$/],
])('%s→%s, %s ∴ %s by dragging only, kept on reload', async (a, b, premise, conclusion, result) => {
  await drag(tile('→'), page.locator('[data-new]'))
  await drag(tile(a), at(0, 0))
  await drag(tile(b), at(0, 1))
  await drag(tile(premise), page.locator('[data-new]'))
  expect(await verdict().innerText()).toBe('')
  await drag(tile(conclusion), at(2))
  await shows(`${a}→${b}`, premise, conclusion)
  await expect.poll(() => verdict().innerText()).toMatch(result)
  await page.reload()
  await shows(`${a}→${b}`, premise, conclusion)
  await expect.poll(() => verdict().innerText()).toMatch(result)
})

test('the same by touch', async () => {
  await page.context().close()
  await open({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true })
  const cdp = await page.context().newCDPSession(page)
  const touch = async (from: Locator, to: Locator) => {
    await from.scrollIntoViewIfNeeded()
    const [x0, y0] = await middle(from)
    const [x1, y1] = await middle(to)
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] })
    for (let i = 1; i <= 5; i++) {
      const point = { x: x0 + ((x1 - x0) * i) / 5, y: y0 + ((y1 - y0) * i) / 5 }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [point] })
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
  }
  await touch(tile('→'), page.locator('[data-new]'))
  await touch(tile('p'), at(0, 0))
  await touch(tile('q'), at(0, 1))
  await touch(tile('p'), page.locator('[data-new]'))
  await touch(tile('q'), at(2))
  await shows('p→q', 'p', 'q')
  await expect.poll(() => verdict().innerText()).toBe('✓ valid')
  await touch(page.locator('.handle').first(), page.locator('[data-new]'))
  await shows('p', 'p→q', 'q')
})

test('clicking inserts, and mixes with typing', async () => {
  await type(NEW)
  for (const symbol of ['p', '→', 'q']) await tile(symbol).click()
  await shows('p→q', '[]')
  await tile('∧').click()
  await shows('p→q∧[]', '[]')
  await type('r', 'Enter')
  await shows('p→q∧r', '[]', '[]')
  await type('(p')
  await tile('∨').click()
  await type('q)', 'Enter')
  await shows('p→q∧r', 'p∨q', '[]', '[]')
})

test('a dropped connective wraps, on the side it is dropped', async () => {
  await type(NEW, 'p->q', 'Enter')
  await drag(tile('∧'), at(0, 1), 0.9)
  await shows('p→q∧[]', '[]', '[]')
  await drag(tile('∨'), at(0, 0), 0.1)
  await shows('[]∨p→q∧[]', '[]', '[]')
  await drag(tile('¬'), at(0).locator('> .part > .symbol'))
  await shows('¬([]∨p→q∧[])', '[]', '[]')
})

test('blocks swap within a formula, copy to another, and leave when dragged out', async () => {
  await type(NEW, 'p->q', 'Enter')
  await drag(at(0, 0), at(0, 1))
  await shows('q→p', '[]', '[]')
  await drag(at(0, 1), at(1))
  await shows('q→p', 'p', '[]')
  await drag(at(0), page.locator('[data-new]'))
  await shows('q→p', 'p', 'q→p', '[]')
  await page.keyboard.press('Control+z')
  await drag(at(1), [500, 600])
  await shows('q→p', '[]', '[]')
  await page.keyboard.press('Control+z')
  await shows('q→p', 'p', '[]')
  await page.mouse.move(...(await middle(at(1))))
  await page.mouse.down()
  await page.mouse.move(500, 600, { steps: 3 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await shows('q→p', 'p', '[]')
})

test('Delete removes a block, then its connective, then the premise', async () => {
  await type(NEW, 'p->q', 'Enter', 'ArrowUp', 'ArrowRight', 'ArrowRight', 'Delete')
  await shows('p→[]', '[]', '[]')
  await type('Delete')
  await shows('p', '[]', '[]')
  await type('Delete')
  await shows('[]', '[]', '[]')
  await type('Delete')
  await shows('[]', '[]')
})

test('premises are reordered, duplicated, removed and cleared', async () => {
  await type(NEW, 'p', 'Enter', 'q', 'Enter', 'r', 'Enter', 'Enter', 's', 'Enter')
  await drag(page.locator('.handle').first(), page.locator('[data-new]'))
  await shows('q', 'r', 'p', 's')
  await page.locator('.handle').nth(2).focus()
  await type('Alt+ArrowUp', 'Alt+ArrowUp')
  await shows('p', 'q', 'r', 's')
  await rows().nth(1).hover()
  await rows().nth(1).getByRole('button', { name: 'Duplicate' }).click()
  await shows('p', 'q', 'q', 'r', 's')
  await rows().nth(0).hover()
  await rows().nth(0).getByRole('button', { name: 'Remove' }).click()
  await shows('q', 'q', 'r', 's')
  await page.getByRole('button', { name: 'Clear', exact: true }).click()
  await shows('[]')
  await page.getByRole('button', { name: 'Undo' }).click()
  await shows('q', 'q', 'r', 's')
  await page.getByRole('button', { name: 'Redo' }).click()
  await shows('[]')
})

test('undo and redo by keyboard, one step per formula', async () => {
  await type(NEW, 'p->q', 'Enter', 'q', 'Control+z')
  await shows('p→q', '[]', '[]')
  await type('Control+z', 'Control+z')
  await shows('[]', '[]')
  await type('Control+Shift+Z', 'Control+y', 'Control+y')
  await shows('p→q', '[q]', '[]')
  await type('Control+z')
  await type('r')
  await shows('p→q', '[r]', '[]')
})

test('a block reopens as text; a connective typed on it continues it', async () => {
  await type(NEW, 'p->q', 'Enter', 'ArrowUp', 'Enter')
  await shows('[p → q]', '[]', '[]')
  await type('|r', 'Enter', 'ArrowUp')
  await shows('p→q∨r', '[]', '[]')
  await type('&s', 'Enter')
  await shows('(p→q∨r)∧s', '[]', '[]')
  await at(0, 1).dblclick()
  await shows('(p→q∨r)∧[s]', '[]', '[]')
})

test('unfinished typing is kept and explained', async () => {
  await type(NEW, 'p ->', 'Enter')
  await shows('[p ->]', '[]')
  expect(await page.locator('p.problem').innerText()).toBe('formula missing')
  await page.reload()
  await shows('[p ->]', '[]')
  await at(0).fill('р')
  expect(await page.locator('p.problem').innerText()).toBe('use Latin letters a–z')
})

test('damaged saved data gives an empty argument, and is put aside', async () => {
  for (const bad of ['{', '{"v":1,"rows":[]}', '{"v":1,"rows":[{"op":"atom","name":"<img src=x>"}]}', '['.repeat(1e5)]) {
    await page.evaluate((s) => {
      addEventListener('pagehide', () => localStorage.setItem('truelogic.argument', s))
    }, bad)
    await page.reload()
    await shows('[]')
    expect(await page.evaluate(() => localStorage.getItem('truelogic.argument.damaged'))).toBe(bad)
  }
})

test('the app says when the argument cannot be stored', async () => {
  const notice = page.getByText('browser storage is full or blocked')
  await page.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError')
    }
  })
  await type(NEW)
  await type('Control+z')
  await shows('[]')
  expect(await notice.count()).toBe(0)
  await type('p')
  await expect.poll(() => notice.count()).toBe(1)
})

test('a formula that is too long is refused as a whole, not cut off', async () => {
  const long = Array(50).fill('(p -> q & r1234567890)').join(' & ')
  await type('q')
  await at(0).fill(long)
  await expect.poll(() => page.locator('.full').innerText()).toBe('too large')
  await shows('[q]')
  await type('1', 'Enter')
  await shows('q1')
  expect(await page.locator('.full').count()).toBe(0)
})

test('the language switch changes every text and is remembered', async () => {
  await type(NEW, 'r', 'Enter', 'Enter', 'w')
  await page.getByRole('button', { name: 'Menu' }).click()
  await page.getByLabel('Language').selectOption('uk')
  await expect.poll(() => verdict().innerText()).toBe('✗ не випливає')
  await expect.poll(countermodel).toBe('r=істина, w=хиба')
  await page.reload()
  await expect.poll(() => page.locator('html').getAttribute('lang')).toBe('uk')
  expect((await page.locator('.laws .name').allInnerTexts())).toEqual(['Тотожність', 'Несуперечність', 'Виключене третє'])
})

test('long formulas wrap instead of widening the page', async () => {
  await page.setViewportSize({ width: 360, height: 740 })
  await type(NEW, Array(20).fill('(p -> q)').join(' & '), 'Enter')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360)
})

test('the conclusion stays in the middle while premises stack above it', async () => {
  const centre = async () => {
    const box = (await page.locator('.field').boundingBox())!
    return box.y + box.height / 2
  }
  const before = await centre()
  expect(Math.abs(before - 360)).toBeLessThan(25)
  await type('q', NEW, 'p', 'Enter', 'r', 'Enter', 'Enter')
  expect(await centre()).toBe(before)
})

test('panels resize within limits, by mouse and keys, and keep their size', async () => {
  const width = async () => (await page.locator('.blocks').boundingBox())!.width
  const edge = page.getByRole('separator')
  await drag(edge, [700, 300])
  expect(await width()).toBeGreaterThan(500)
  await drag(edge, [20, 300])
  expect(await width()).toBeLessThanOrEqual(1280 * 0.48)
  await drag(edge, [1270, 300])
  expect(await width()).toBe(250)
  await edge.focus()
  await type('ArrowLeft')
  expect(await width()).toBe(270)
  await page.reload()
  expect(await width()).toBe(270)
  await page.getByRole('button', { name: 'Menu' }).click()
  await expect.poll(() => edge.count()).toBe(2)
  await drag(edge.first(), [700, 300])
  expect((await page.locator('.panel').first().boundingBox())!.width).toBe(420)
})

test('laws are blocks like the others, with details behind (?)', async () => {
  const law = page.locator('.laws .card').last()
  await law.getByRole('button', { name: 'Details' }).click()
  expect(await law.innerText()).toContain('Either a statement or its negation is true.')
  await drag(law.locator('.block').first(), at(0))
  await shows('p∨¬p')
  await expect.poll(() => verdict().innerText()).toBe('✓ valid')
})

test('contradictory premises are named instead of shown as valid', async () => {
  await type('⊤ & ⊥', NEW, 'p', 'Enter', 'q', 'Enter', '~p', 'Enter', 'Enter')
  await expect.poll(() => verdict().innerText()).toMatch(/contradictory premises\s+P1, P3 cannot all be true/)
  expect(await verdict().innerText()).not.toContain('✓')
  expect(await page.locator('.clash').allInnerTexts()).toEqual(['P1', 'P3'])
})

test('(x) clears only the conclusion', async () => {
  const clear = page.getByRole('button', { name: 'Clear conclusion' })
  expect(await clear.count()).toBe(0)
  await type('p -> q', NEW, 'p', 'Enter', 'Enter')
  await clear.click()
  await shows('p', '[]')
  await type('r')
  await shows('p', '[r]')
})

test('the verdict stands beside the conclusion, which takes its colour', async () => {
  const box = async (selector: string) => (await page.locator(selector).boundingBox())!
  const outline = () => page.locator('.field').evaluate((el) => getComputedStyle(el).borderTopColor)
  await type('p | ~p', 'Enter')
  await expect.poll(outline).toBe('rgb(95, 211, 138)')
  const field = await box('.field')
  expect((await box('output')).x).toBeGreaterThanOrEqual(field.x + field.width)
  expect(field.width).toBeGreaterThan(500)
  await page.getByRole('button', { name: 'Clear conclusion' }).click()
  await type('q', 'Enter')
  await expect.poll(outline).toBe('rgb(255, 128, 120)')
  await page.setViewportSize({ width: 390, height: 780 })
  expect((await box('output')).y).toBeGreaterThanOrEqual((await box('.field')).y + (await box('.field')).height)
})
