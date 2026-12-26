import type { ResultView } from '../../contract'
import Table from './Table.svelte'

export default { kind: 'result', id: 'table', order: 2, shows: (r) => !!r.table, component: Table } satisfies ResultView
