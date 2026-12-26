import type { ResultView } from '../../contract'
import Steps from './Steps.svelte'

export default { kind: 'result', id: 'steps', order: 1, shows: (r) => !!r.proof, component: Steps } satisfies ResultView
