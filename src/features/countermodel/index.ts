import type { ResultView } from '../../contract'
import Countermodel from './Countermodel.svelte'

export default { kind: 'result', id: 'countermodel', order: 4, shows: (r) => !!r.countermodel, component: Countermodel } satisfies ResultView
