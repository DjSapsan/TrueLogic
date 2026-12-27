<script lang="ts">
  import { untrack } from 'svelte'
  import { fault, type Formula, type PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import About from '../../library/About.svelte'
  import { check, proven, type Checked, type Line, type OwnRule } from './check'
  import OwnRules from './OwnRules.svelte'
  import { shared } from './shared.svelte'
  import type { Argument } from './store'
  import { Suggestions } from './suggest'
  import { citation, sign } from './words'

  const props: PanelProps = $props()
  const { print, rows } = $derived(props)

  const TERMS: Record<string, { classical: boolean; firstOrder: boolean }> = {
    'classical-propositional': { classical: true, firstOrder: false },
    'classical-first-order': { classical: true, firstOrder: true },
    'intuitionistic-propositional': { classical: false, firstOrder: false },
  }
  const terms = $derived(TERMS[props.logic])

  /** By content, so that other edits change nothing here. */
  const argument = $derived(
    !terms || props.unfinished
      ? ''
      : JSON.stringify({ logic: props.logic, premises: props.premises.map((p) => p.formula), conclusion: props.conclusion } satisfies Argument),
  )
  const { premises, conclusion: goal } = $derived((argument ? JSON.parse(argument) : { premises: [], conclusion: null }) as Argument)
  let ready = $state(false)
  let picked = $state.raw<number[]>([])
  $effect.pre(() => {
    ready = !!argument
    if (!argument) return
    untrack(() => {
      const before = JSON.stringify(shared.lines)
      shared.open(JSON.parse(argument))
      if (JSON.stringify(shared.lines) !== before) picked = []
    })
  })

  const { lines, depth } = $derived(shared)
  const checked = $derived<Checked[]>(terms ? check(lines, premises, terms) : [])

  const chosen = $derived(picked.filter((n) => lines[n] && !checked[n]!.problem))
  const situation = $derived(terms && ready ? new Suggestions({ lines, checked, premises, goal, terms, own: shared.rules, depth, chosen }) : null)

  let typed = $state('')
  const wanted = $derived.by((): { formula?: Formula; problem?: string } => {
    if (!typed.trim()) return {}
    const parsed = props.parse(typed)
    if (!parsed.ok) return { problem: t(`parse.${parsed.code}`, { char: String.fromCodePoint(typed.codePointAt(parsed.at) ?? 32) }) }
    const wrong = fault([...premises, parsed.formula])
    return wrong ? { problem: t(`fault.${wrong.code}`, { name: wrong.name }) } : { formula: parsed.formula }
  })
  const steps = $derived(situation?.steps() ?? [])
  const assumptions = $derived(situation?.assumptions() ?? [])
  const typedSteps = $derived(situation && wanted.formula ? [...situation.steps(wanted.formula), ...situation.assumptions(wanted.formula).map((a) => a.line)] : [])

  const FIRST = 6
  let full = $state({ steps: false, assumptions: false })

  /** Whether own rules are valid in the present logic, by content. */
  let verdicts = $state.raw<Record<string, 'valid' | 'invalid' | 'unknown'>>({})
  const id = ({ premises, conclusion }: OwnRule) => JSON.stringify([props.logic, premises, conclusion])
  const verdict = (rule: OwnRule) => verdicts[id(rule)]
  const asked = $derived(JSON.stringify([...new Map([...shared.rules, ...lines.flatMap((l) => l.own ?? [])].map((r) => [id(r), { name: '', premises: r.premises, conclusion: r.conclusion }])).values()]))
  $effect(() => {
    const { check: ask, logic } = props
    if (!TERMS[logic]) return
    let live = true
    void (async () => {
      const found: typeof verdicts = {}
      for (const rule of JSON.parse(asked) as OwnRule[]) {
        const premises = rule.premises.map((formula, i) => ({ id: `${i}`, formula }))
        const { status } = await ask({ v: 1, id: 'rule', logic, premises, conclusion: rule.conclusion })
        if (!live) return
        found[JSON.stringify([logic, rule.premises, rule.conclusion])] = status === 'error' ? 'unknown' : status
        verdicts = { ...verdicts, ...found }
      }
    })()
    return () => (live = false)
  })

  const rests = $derived(proven(lines, checked, goal, (rule) => verdict(rule) === 'valid'))

  function add(line: Line) {
    shared.add(line)
    picked = []
    typed = ''
    full = { steps: false, assumptions: false }
  }
  function pick(n: number) {
    picked = picked.includes(n) ? picked.filter((m) => m !== n) : [...picked, n]
  }
  function change(how: () => void) {
    how()
    picked = []
  }
  const mark = (rule: OwnRule) => (verdict(rule) === 'invalid' ? '✗ ' : verdict(rule) === 'valid' ? '' : '? ')
</script>

{#snippet offer(line: Line, note = '')}
  <button class="take" onclick={() => add(line)}>
    <span>{print(line.formula)}</span>
    <small>{note || `${line.own ? mark(line.own) + line.own.name : t(`deduce.rule.${line.rule as Exclude<Line['rule'], 'own'>}`)} ${citation(line)}`}</small>
  </button>
{/snippet}

{#snippet more(count: number, list: 'steps' | 'assumptions')}
  {#if count > FIRST && !full[list]}
    <button class="more quiet" onclick={() => (full[list] = true)}>▸ {t('found.more', { n: count - FIRST })}</button>
  {/if}
{/snippet}

<About title={t('panel.deduction')} text={t('deduce.info')} />
{#if !terms}
  <p>{t('deduce.unavailable')}</p>
{:else if props.unfinished}
  <p role="status">{t('values.unfinished')}</p>
{:else}
  <ol class="proof">
    {#each lines as line, i (i)}
      {const { problem, within } = $derived(checked[i]!)}
      {const name = $derived(line.rule === 'premise' ? (rows[props.premises[i]?.id ?? ''] ?? '') : `${sign(line)} ${citation(line)}`)}
      <li class={[problem && 'bad']}>
        <span class="number">{i + 1}</span>
        {#each within as start (start)}<span class={['bar', start === i && 'start']}></span>{/each}
        <button
          class={['line', line.rule === 'assume' && 'assumed']}
          aria-pressed={chosen.includes(i)}
          aria-label="{t('deduce.line', { n: i + 1 })}: {print(line.formula)}"
          disabled={!!problem}
          onclick={() => pick(i)}
        >
          <span class="formula">{print(line.formula)}</span>
          <small title={line.own ? line.own.name : t(`deduce.rule.${line.rule as Exclude<Line['rule'], 'own'>}`)}>{name}</small>
          {#if problem}<small class="problem">✗ {t(`deduce.problem.${problem}`)}</small>{/if}
        </button>
        {#if line.rule !== 'premise' || problem}
          {const label = $derived(t('deduce.remove', { n: i + 1 }))}
          <button class="drop quiet" title={label} aria-label={label} onclick={() => change(() => shared.remove(i))}>×</button>
        {/if}
      </li>
    {/each}
  </ol>

  <p class={['goal', rests && (rests.length ? 'warn' : 'done')]} role="status">
    {#if !goal}{t('deduce.no-goal')}
    {:else if !rests}∴ {t('deduce.goal', { a: print(goal) })}
    {:else if rests.length}⚠&#xFE0E; {t('deduce.rests', { list: rests.map((r) => mark(r) + r.name).join(', ') })}
    {:else}✓ {t('deduce.proven')}{/if}
  </p>
  <div class="tools">
    <button disabled={!shared.canUndo} onclick={() => change(() => shared.undo())}>{t('deduce.undo')}</button>
    <button disabled={!lines.some((l) => l.rule !== 'premise')} onclick={() => change(() => shared.clear())}>{t('clear')}</button>
    {#if depth}<button onclick={() => change(() => shared.end())}>{t('deduce.end')}</button>{/if}
  </div>
  {#if shared.failed}<p role="alert">{t('shelf.full')}</p>{/if}

  <section aria-label={t('deduce.next')}>
    <h3>{t('deduce.next')}{chosen.length ? `: ${chosen.map((n) => n + 1).join(', ')}` : ''}</h3>
    {#each full.steps ? steps : steps.slice(0, FIRST) as line (`${line.rule} ${line.own?.name} ${line.depth} ${JSON.stringify(line.formula)}`)}{@render offer(line)}{:else}
      <p>{t(chosen.length ? 'deduce.none' : 'deduce.choose')}</p>
    {/each}
    {@render more(steps.length, 'steps')}
  </section>

  <section aria-label={t('deduce.assume')}>
    <h3>{t('deduce.assume')}</h3>
    <div class="chips">
      {#each full.assumptions ? assumptions : assumptions.slice(0, FIRST) as { line, source } (JSON.stringify(line.formula))}
        <button class="take guess" onclick={() => add(line)}>
          <span>{print(line.formula)}</span>
          {#if source !== undefined}<small>{t(lines[source]!.formula.op === 'or' ? 'deduce.case' : 'deduce.witness', { n: source + 1 })}</small>{/if}
        </button>
      {/each}
    </div>
    {@render more(assumptions.length, 'assumptions')}
  </section>

  <section>
    <input bind:value={typed} placeholder={t('deduce.typed')} aria-label={t('deduce.typed')} autocomplete="off" autocapitalize="off" spellcheck="false" maxlength="1000" />
    {#if wanted.problem}<p role="alert">{wanted.problem}</p>{/if}
    {#each typedSteps as line (`${line.rule} ${line.own?.name} ${line.depth}`)}{@render offer(line)}{/each}
  </section>

  <OwnRules parse={props.parse} spell={props.spell} {verdict} />
{/if}

<style>
  .proof {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: stretch;
  }
  .number {
    flex: none;
    align-self: center;
    min-width: 1.2em;
    padding-right: 6px;
    color: var(--dim);
    font-size: 15px;
    text-align: right;
  }
  .bar {
    flex: none;
    width: 8px;
    border-left: 1px solid var(--dim);
  }
  .bar.start {
    margin-top: 6px;
  }
  .line {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 0 10px;
    padding: 3px 8px;
    border-color: transparent;
    background: none;
    text-align: left;
  }
  .line:disabled {
    opacity: 1;
  }
  /* the bar under an assumption */
  .assumed .formula {
    border-bottom: 1px solid var(--dim);
  }
  .formula,
  .take span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .line small {
    margin-left: auto;
  }
  .bad .formula {
    color: var(--dim);
    text-decoration: line-through;
  }
  .problem {
    flex-basis: 100%;
    color: var(--bad);
  }
  .drop {
    flex: none;
    width: 28px;
    padding: 0;
    color: var(--dim);
  }
  .goal {
    margin: 8px 0;
    overflow-wrap: anywhere;
  }
  .done {
    color: var(--ok);
  }
  .tools,
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .tools button {
    font-size: 16px;
  }
  section {
    margin-top: 12px;
    padding-top: 10px;
    border-top: 1px solid var(--line);
  }
  h3 {
    margin-bottom: 6px;
    color: var(--dim);
    font-size: 16px;
  }
  p {
    font-size: 16px;
  }
  p:not(.done, .warn, [role='alert']) {
    color: var(--dim);
  }
  .take {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    justify-content: space-between;
    gap: 0 10px;
    width: 100%;
    margin-top: 6px;
    text-align: left;
  }
  .chips .take {
    width: auto;
    margin: 0;
    border-style: dashed;
  }
  .more {
    margin-top: 6px;
    color: var(--dim);
    font-size: 16px;
  }
  input {
    width: 100%;
  }
</style>
