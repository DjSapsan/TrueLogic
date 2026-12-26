import type { PanelTab } from '../../contract'
import Dictionary from './Dictionary.svelte'

export default { kind: 'panel', id: 'dictionary', order: 1, component: Dictionary } satisfies PanelTab
