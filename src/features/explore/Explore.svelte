<script lang="ts">
  import type { Formula, PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import About from '../../library/About.svelte'
  import { explore, key, opposite, statements, type Findings, type Question } from './explore'

  const props: PanelProps = $props()
  const { print, rows, premises, conclusion } = $derived(props)

  const facts = $derived(statements(props.symbols, [...premises.map((p) => p.formula), ...(conclusion ? [conclusion] : [])]))
  const assumed = $derived(new Set(premises.filter((p) => !p.axiom).map((p) => key(p.formula))))

  let found = $state.raw<Findings>({})
  /** By content, so that other edits do not start the search again. */
  const question = $derived(props.unfinished ? '' : JSON.stringify({ logic: props.logic, premises, conclusion, facts } satisfies Question))
  $effect(() => {
    if (!question) {
      found = {}
      return
    }
    const { check } = props
    let live = true
    let latest: Findings = {}
    // a quick search replaces the old findings at once; those of a slow one appear as they come
    let slow = false
    const timer = setTimeout(() => {
      slow = true
      found = latest
    }, 200)
    void explore(
      JSON.parse(question),
      (request) => (live ? check(request) : new Promise(() => {})),
      (next) => {
        latest = next
        if (slow || next.explained || next.conflict) found = next
      },
    )
    return () => {
      live = false
      clearTimeout(timer)
    }
  })

  const FIRST = 6
  /** Lists shown in full. */
  let full = $state<Record<string, boolean>>({})
  const cut = <T,>(list: T[], id: string) => (full[id] ? list : list.slice(0, FIRST))
</script>

{#snippet more(list: unknown[], id: string)}
  {#if list.length > FIRST && !full[id]}
    <button class="more quiet" onclick={() => (full[id] = true)}>▸ {t('found.more', { n: list.length - FIRST })}</button>
  {/if}
{/snippet}

<section>
  <About title={t('values')} text={t('values.info')} />
  {#if found.conflict}
    <p class="warn" role="status">⚠&#xFE0E; {t('values.conflict')}</p>
  {:else if props.unfinished}
    <p role="status">{t('values.unfinished')}</p>
  {/if}
  {#each facts as fact (key(fact))}
    {const [yes, no] = $derived([fact, opposite(fact)].map((f: Formula) => assumed.has(key(f))))}
    {const value = $derived(yes || no ? 'set' : found.values?.[key(fact)])}
    <div class="fact" role="group" aria-label={print(fact)}>
      <span class="name">{print(fact)}</span>
      <span class="choice">
        {#if value}<small class={value}>{t(`value.${value}`)}</small>{/if}
        <button aria-pressed={yes} onclick={() => props.assume(fact, yes ? null : true)}>{t('true')}</button>
        <button aria-pressed={no} onclick={() => props.assume(fact, no ? null : false)}>{t('false')}</button>
      </span>
    </div>
  {:else}
    <p>{t('values.empty')}</p>
  {/each}
</section>

{#if premises.length && !props.unfinished && !found.conflict}
  <section>
    <About title={t('consequences')} text={t('consequences.info')} />
    {#each cut(found.consequences ?? [], 'consequences') as { given, formula, from } ([...given, formula].map(key).join())}
      <button class="take" onclick={() => props.add(given, formula)}>
        <span>{given.map(print).join(', ')} <span class="dim">∴</span> {print(formula)}</span>
        <small>{from.map((id) => rows[id]).join(', ')}</small>
      </button>
    {:else}
      <p>{found.consequences ? t('found.none') : '…'}</p>
    {/each}
    {@render more(found.consequences ?? [], 'consequences')}
  </section>

  <section>
    <About title={t('abduction')} text={t('abduction.info')} note={found.explained?.length ? t('abduction.label') : ''} />
    {#each found.explained ?? [] as { formula, id = '', by } (id)}
      <p>{t(id ? 'abduction.why' : 'abduction.missing', { a: print(formula) })}</p>
      {#each cut(by, id) as given (given.map(key).join())}
        <button class="take guess" onclick={() => props.add(given)}>{given.map(print).join(', ')}</button>
      {/each}
      {@render more(by, id)}
    {:else}
      <p>{found.explained ? t('found.none') : '…'}</p>
    {/each}
  </section>
{/if}
{#if found.partial}<p role="status">{t('values.partial')}</p>{/if}

<style>
  section + section {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }
  p {
    margin: 8px 0 4px;
    font-size: 16px;
    overflow-wrap: anywhere;
  }
  p:not(.warn) {
    color: var(--dim);
  }
  .fact {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 2px 6px;
    margin-top: 6px;
  }
  .name {
    flex: auto;
    overflow-wrap: anywhere;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-left: auto;
  }
  .choice button {
    font-size: 16px;
  }
  .choice small {
    margin-right: 4px;
  }
  .forced,
  .impossible {
    color: var(--fg);
  }
  .take {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    width: 100%;
    margin-top: 6px;
    text-align: left;
  }
  .take span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .take small {
    flex: 0 1 auto;
    text-align: right;
  }
  .guess {
    border-style: dashed;
  }
  .more {
    margin-top: 6px;
    color: var(--dim);
    font-size: 16px;
  }
</style>
