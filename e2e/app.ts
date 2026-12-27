import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import { chromium, type Browser, type BrowserContextOptions, type Locator, type Page } from 'playwright-core'
import { afterAll, afterEach, beforeAll, beforeEach, expect, test } from 'vitest'

let server: ChildProcess
let url: string
let browser: Browser
export let page: Page
let problems: string[]

beforeAll(async () => {
  server = spawn('python3', ['server/serve.py', '0'], { stdio: ['ignore', 'pipe', 'ignore'] })
  url = String((await once(server.stdout!, 'data'))[0]).trim()
  browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome' })
})
afterAll(async () => {
  await browser?.close()
  server?.kill()
})

export async function open(options: BrowserContextOptions = {}) {
  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 1280, height: 720 }, ...options })
  context.setDefaultTimeout(4000)
  page = await context.newPage()
  page.on('pageerror', (e) => problems.push(String(e)))
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()))
  await page.goto(url)
}
beforeEach(async () => {
  problems = []
  await open()
})
afterEach(async () => {
  await page.context().close()
  expect(problems).toEqual([])
})

export const rows = () => page.locator('[data-row]')
/** A block or slot: row number, then operand indexes. */
export const at = (row: number, ...steps: number[]) =>
  rows().nth(row).locator(`xpath=.//*[@data-path = concat(ancestor::*[@data-row]/@data-row, "${steps.map((i) => `/${i}`).join('')}")]`)
export const tile = (symbol: string) =>
  page.locator('.statements .take, .connectives .take').filter({ has: page.getByText(symbol, { exact: true }) }).locator('.block').first()
export const NEW = 'Shift+Enter'
export const verdict = () => page.locator('output')
/** Opens the countermodel, if it is not open, and reads it. */
export const countermodel = async () => {
  const button = page.getByRole('button', { name: /countermodel|контрмодель/ })
  if ((await button.getAttribute('aria-expanded')) === 'false') await button.click()
  return page.getByRole('region', { name: /countermodel|контрмодель/ }).innerText().then((s) => s.replace(/\n/g, ', '))
}
export const formulas = () => page.locator('.formula').evaluateAll((all) =>
  all.map((el) => {
    const read = (n: Element): string =>
      n instanceof HTMLInputElement ? `[${n.value}]` : n.children.length ? [...n.children].map(read).join('') : n.textContent!
    return read(el.firstElementChild!)
  }),
)
export const shows = (...expected: string[]) => expect.poll(formulas).toEqual(expected)

export const middle = async (target: Locator, x = 0.5) => {
  const box = (await target.boundingBox())!
  return [box.x + box.width * x, box.y + box.height / 2] as const
}
export async function drag(from: Locator, to: Locator | readonly [number, number], x = 0.5) {
  await from.scrollIntoViewIfNeeded()
  await page.mouse.move(...(await middle(from)))
  await page.mouse.down()
  await page.mouse.move(...('boundingBox' in to ? await middle(to, x) : to), { steps: 5 })
  await page.mouse.up()
}
export const type = async (...keys: string[]) => {
  for (const key of keys) await (/^(Enter|Tab|Delete|Backspace|F2|Arrow.*|.*\+.+)$/.test(key) ? page.keyboard.press(key) : page.keyboard.type(key))
}

