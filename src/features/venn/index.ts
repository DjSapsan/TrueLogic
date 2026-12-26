import type { ResultView } from '../../contract'
import Venn from './Venn.svelte'

export default { kind: 'result', id: 'venn', order: 3, shows: (r) => !!r.venn, component: Venn } satisfies ResultView
