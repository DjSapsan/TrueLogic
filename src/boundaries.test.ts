// Enforces the import table in PLAN.md §4.
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative, sep } from 'node:path'
import { expect, test } from 'vitest'

const allowed: Record<string, string[]> = {
  contract: [],
  engine: ['contract'],
  syntax: ['contract'],
  ui: ['contract', 'i18n'],
  library: ['contract', 'i18n'],
  i18n: [],
  features: ['contract', 'i18n', 'library'],
}
const packages: Record<string, RegExp> = { ui: /^svelte(\/|$)/, library: /^svelte(\/|$)/, features: /^svelte(\/|$)/, 'main.ts': /^svelte$/ }

const src = import.meta.dirname
const imports = /(?<!['"`])\b(?:from|import|new URL|glob)\s*(?:<[^>]*>)?\s*\(?\s*['"`]([^'"`\n]+)['"`]/g

export function violations(file: string, code: string): string[] {
  const part = file.split(sep)[0]!
  return [...code.matchAll(imports)].flatMap(([, to]) => {
    const bad = [`${file} imports ${to}`]
    if (!to!.startsWith('.')) return packages[part]?.test(to!) ? [] : bad
    const [target, name] = relative(src, join(src, dirname(file), to!)).split(sep)
    if (target === 'features' && name !== '*' && name !== file.split(sep)[1]) return bad
    return part === 'main.ts' || target === part || allowed[part]?.includes(target!) ? [] : bad
  })
}

test('parts import only what the plan allows', () => {
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /(?<!\.test)\.(ts|svelte)$/.test(f))
  expect(files).toContain('main.ts')
  expect(files.flatMap((f) => violations(f, readFileSync(join(src, f), 'utf8')))).toEqual([])
})

test.each([
  ['ui/App.svelte', `import { solve } from '../engine/solve'`],
  ['ui/a/b.ts', `const e = await import("../../engine/solve")`],
  ['engine/solve.ts', `export { t } from '../i18n'`],
  ['engine/solve.ts', `import '../ui/app.css'`],
  ['contract/index.ts', `import { x } from '../engine'`],
  ['main.ts', `import x from './features/venn'`],
  ['features/venn/index.ts', `import x from '../table'`],
  ['engine/solve.ts', `import _ from 'lodash'`],
])('catches %s: %s', (file, code) => expect(violations(join(file), code)).toHaveLength(1))
