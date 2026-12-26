import type { PanelTab } from '../../contract'
import Deduction from './Deduction.svelte'

export default { kind: 'panel', id: 'deduction', order: 4, component: Deduction } satisfies PanelTab
