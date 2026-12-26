import { mount } from 'svelte'
import type { Feature } from './contract'
import { createSolver } from './engine/client'
import { logics } from './engine/logics'
import { syntax } from './syntax'
import App from './ui/App.svelte'

const spawn = () => new Worker(new URL('./engine/worker.ts', import.meta.url), { type: 'module' })
const features = Object.values(import.meta.glob<Feature>('./features/*/index.ts', { eager: true, import: 'default' }))
features.sort((a, b) => a.order - b.order)

mount(App, { target: document.body, props: { logics, syntax, solve: createSolver(spawn), check: createSolver(spawn), recheck: createSolver(spawn), features } })
