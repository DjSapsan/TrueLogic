import { svelte } from '@sveltejs/vite-plugin-svelte'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

// For hosts that send no headers. Build only: the dev server injects inline styles.
const csp: Plugin = {
  name: 'csp',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      injectTo: 'head-prepend',
      attrs: {
        'http-equiv': 'Content-Security-Policy',
        content:
          "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'none'",
      },
    },
  ],
}

export default defineConfig({
  base: './',
  plugins: [svelte(), csp],
  build: { assetsInlineLimit: 0 },
  test: { testTimeout: 20_000 },
})
