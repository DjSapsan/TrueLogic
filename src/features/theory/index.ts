import type { TheoryTool } from '../../contract'
import Sentence from './Sentence.svelte'
import Theorems from './Theorems.svelte'
import Theory from './Theory.svelte'
import Verdict from './Verdict.svelte'

export default { kind: 'theory', id: 'theory', order: 2, component: Theory, axiom: Sentence, theorems: Theorems, verdict: Verdict } satisfies TheoryTool
