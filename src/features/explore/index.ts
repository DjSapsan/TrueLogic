import type { PanelTab } from '../../contract'
import Explore from './Explore.svelte'

export default { kind: 'panel', id: 'explore', order: 3, component: Explore } satisfies PanelTab
