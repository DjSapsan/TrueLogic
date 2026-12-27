import type { PanelTab } from '../../contract'
import Induction from './Induction.svelte'

/** Where deduction leaves something open. */
const shows: PanelTab['shows'] = (logic, response) => logic.startsWith('classical-') && (response?.status === 'invalid' || response?.status === 'unknown')

export default { kind: 'panel', id: 'induction', order: 4, shows, component: Induction } satisfies PanelTab
