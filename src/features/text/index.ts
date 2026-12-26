import type { ResultView } from '../../contract'
import Text from './Text.svelte'

export default { kind: 'result', id: 'text', order: 0, shows: (r) => r.status !== 'error', component: Text } satisfies ResultView
