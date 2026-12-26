import type { ResultView } from '../../contract'
import Worlds from './Worlds.svelte'

export default { kind: 'result', id: 'worlds', order: 5, shows: (r) => !!r.worlds, component: Worlds } satisfies ResultView
