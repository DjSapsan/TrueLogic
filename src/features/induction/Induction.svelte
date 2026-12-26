<script module lang="ts">
  /** Kept while other tabs are shown. */
  const assumed = $state({ priors: {} as Record<string, number>, others: null as number | null })
</script>

<script lang="ts">
  import type { Formula, PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import About from '../../library/About.svelte'
  import { BOUNDS, fraction, percent, support, type Question, type Ratio, type Support } from './support'

  const props: PanelProps = $props()

  const refused = $derived(
    !props.logic.startsWith('classical-') ? 'induction.logic' : props.unfinished ? 'values.unfinished' : !props.conclusion ? 'induction.no-conclusion' : null,
  )
  const formulas = $derived({ premises: props.premises.map((p) => p.formula), conclusion: props.conclusion })
  /** By content, so that other edits do not calculate it again. */
  const question = $derived(refused ? '' : JSON.stringify({ ...formulas, priors: assumed.priors, others: assumed.others ?? 10 }))
  const answer = $derived(question ? support(JSON.parse(question) as Question) : null)

  const atoms = $derived(props.symbols.filter((s) => s.kind === 'atom').map((s) => s.symbol))
  const things = $derived(props.symbols.some((s) => s.kind !== 'atom') || /"op":"(forall|exists)"/.test(question))
  /** Some assumption shown below is still at its default. */
  const unset = $derived((things && assumed.others === null) || atoms.some((a) => assumed.priors[a] === undefined))
  let why = $state(false)
  const predicates = $derived(/"op":"pred"/.test(question))
  /** The answer on display may still be that to the argument before. */
  const proven = $derived.by(() => {
    if (!props.answered) return false
    const { request, response } = props.answered
    const asked = JSON.stringify({ premises: request.premises.map((p) => p.formula), conclusion: request.conclusion })
    return response.status === 'valid' && !response.conflict && asked === JSON.stringify(formulas)
  })
  const said = (f: Formula) => props.print(f)
  const EFFECTS = { 1: 'induction.raise', [-1]: 'induction.lower', 0: 'induction.same' } as const

  /** A whole number within limits, or nothing for the time being. */
  const read = (e: Event, max: number) => {
    const { value } = e.currentTarget as HTMLInputElement
    return /^\d{1,6}$/.test(value) ? Math.min(+value, max) : null
  }
</script>

{#snippet number(ratio: Ratio)}<strong>{percent(ratio)}</strong> <span class="dim">{fraction(ratio)}</span>{/snippet}

{#snippet depends()}
  <button class="depends" aria-expanded={why} onclick={() => (why = !why)}>{t('induction.depends')}</button>
{/snippet}

{#snippet result({ before, after, effect }: Support)}
  <dl>
    <dt>{t('induction.before')}</dt>
    <dd>{#if unset}{@render depends()}{:else}{@render number(before)}{/if}</dd>
    <dt>{t('induction.after')}</dt>
    <dd>{#if unset}{@render depends()}{:else if after}{@render number(after)}{:else}{t('induction.undefined')}{/if}</dd>
  </dl>
  {#if !unset}<p class={['effect', after && EFFECTS[effect].slice(10)]}>{t(after ? EFFECTS[effect] : 'induction.undefined.info')}</p>{/if}
{/snippet}

<section>
  <About title={t('induction')} text={t('induction.info')} note={refused || proven ? '' : t('abduction.label')} />
  {#if refused}
    <p role="status">{t(refused)}</p>
  {:else if typeof answer === 'string'}
    <p role="status">{t(`induction.${answer}`)}</p>
  {:else if answer}
    <p class="claim">∴ {said(props.conclusion!)}{#if proven}<small>&nbsp;— {t('induction.proven')}</small>{/if}</p>
    {#if predicates}
      {#each ['learning', 'static'] as const as measure (measure)}
        <div class="measure" role="group" aria-label={t(`induction.${measure}`)}>
          <About title={t(`induction.${measure}`)} text={t(`induction.${measure}.info`)} />
          {@render result(answer[measure])}
        </div>
      {/each}
    {:else}
      {@render result(answer.learning)}
    {/if}
    {#if unset && why}<p>{t('induction.depends.info')}</p>{/if}
  {/if}
</section>

{#if !refused && (things || atoms.length)}
  <section>
    <h2>{t('induction.assumed')}</h2>
    {#if things}
      <div class="assumed">
        <label for="induction-others">{t('induction.others')}</label>
        <input
          id="induction-others"
          type="number"
          min="0"
          max={BOUNDS.others}
          value={assumed.others ?? 10}
          oninput={(e) => (assumed.others = read(e, BOUNDS.others) ?? assumed.others)}
          onchange={(e) => (e.currentTarget.value = `${assumed.others ?? 10}`)}
        />
      </div>
      <p>{t('induction.others.info')}</p>
    {/if}
    {#each atoms as atom (atom)}
      {const said = $derived(props.print({ op: 'atom', name: atom }))}
      <div class="assumed">
        <label for="induction-{atom}">{said}</label>
        <input
          id="induction-{atom}"
          type="number"
          min="0"
          max="100"
          aria-label={t('induction.prior', { a: said })}
          value={assumed.priors[atom] ?? 50}
          oninput={(e) => (assumed.priors[atom] = read(e, 100) ?? assumed.priors[atom] ?? 50)}
          onchange={(e) => (e.currentTarget.value = `${assumed.priors[atom] ?? 50}`)}
        />
        %
      </div>
    {/each}
    {#if atoms.length}<p>{t('induction.priors.info')}</p>{/if}
  </section>
{/if}

<style>
  section + section {
    margin-top: 14px;
    padding-top: 12px;
    border-top: 1px solid var(--line);
  }
  p {
    margin: 6px 0;
    color: var(--dim);
    font-size: 16px;
    overflow-wrap: anywhere;
  }
  .claim {
    color: var(--fg);
    font-size: inherit;
  }
  .measure {
    margin-top: 10px;
    padding: 8px 10px;
    border: 1px solid var(--line);
    border-radius: 14px;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 2px 12px;
    margin: 0;
  }
  dt {
    color: var(--dim);
    font-size: 16px;
    align-self: center;
  }
  dd {
    margin: 0;
    text-align: right;
  }
  .raise {
    color: var(--ok);
  }
  .lower {
    color: var(--bad);
  }
  .same {
    color: var(--fg);
  }
  .effect {
    margin-bottom: 0;
  }
  .depends {
    font: inherit;
    padding: 0;
    border: 0;
    background: none;
    color: var(--dim);
    font-style: italic;
    text-decoration: underline;
  }
  .assumed {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-top: 6px;
  }
  label {
    flex: 1;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  input {
    width: 5em;
    text-align: right;
  }
</style>
