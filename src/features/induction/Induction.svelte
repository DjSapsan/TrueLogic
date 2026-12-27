<script module lang="ts">
  /** As typed; kept while other tabs are shown, for one argument. */
  const assumed = $state({ priors: {} as Record<string, string>, others: '', started: 0 })
</script>

<script lang="ts">
  import type { PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import About from '../../library/About.svelte'
  import { BOUNDS, fraction, percent, support, type Question, type Ratio, type Support } from './support'

  const props: PanelProps = $props()

  $effect.pre(() => {
    if (assumed.started !== props.started) Object.assign(assumed, { priors: {}, others: '', started: props.started })
  })

  const refused = $derived(
    !props.logic.startsWith('classical-')
      ? 'induction.logic'
      : props.unfinished
        ? 'values.unfinished'
        : !props.conclusion
          ? 'induction.no-conclusion'
          : props.answered?.response.status === 'valid'
            ? 'induction.settled'
            : null,
  )
  const atoms = $derived(props.symbols.filter((s) => s.kind === 'atom').map((s) => s.symbol))

  /** Nothing if it is not a number within limits. */
  const read = (text = '', shape: RegExp, max: number) => (shape.test(text.trim()) && +text.replace(',', '.') <= max ? +text.replace(',', '.') : undefined)
  const prior = (atom: string) => read(assumed.priors[atom], /^\d+([.,]\d{1,3})?$/, 100)
  const others = $derived(read(assumed.others, /^\d+$/, BOUNDS.others))

  /** By content, so that other edits do not calculate it again. */
  const question = $derived(
    refused
      ? ''
      : JSON.stringify({
          premises: props.premises.map((p) => p.formula),
          conclusion: props.conclusion,
          priors: Object.fromEntries(atoms.map((a) => [a, prior(a)])),
          others: others ?? 10,
        }),
  )
  const answer = $derived(question ? support(JSON.parse(question) as Question) : null)
  const predicates = $derived(/"op":"pred"/.test(question))
  /** Without quantifiers it makes no difference how many other things there are. */
  const quantified = $derived(/"op":"(forall|exists)"/.test(question))
  const ready = $derived(atoms.every((a) => prior(a) !== undefined) && (!quantified || others !== undefined))
  let why = $state(false)

  const same = (a: Ratio | null, b: Ratio | null) => a?.over === b?.over && a?.under === b?.under
  /** Whether there is one number, whatever else could be assumed. */
  const fixed = (a: Ratio | null, b: Ratio | null) => (ready ? same(a, b) : !predicates && (!a || !a.over || a.over === a.under))
  const EFFECTS = { 1: 'induction.raise', [-1]: 'induction.lower', 0: 'induction.same' } as const
</script>

{#snippet value(a: Ratio | null, b: Ratio | null)}
  {#if !fixed(a, b)}
    <button class="depends" aria-expanded={why} onclick={() => (why = !why)}>{t('induction.depends')}</button>
  {:else if a}
    <strong>{percent(a)}</strong> <span class="dim">{fraction(a)}</span>
  {:else}
    {t('induction.undefined')}
  {/if}
{/snippet}

{#snippet result(a: Support, b: Support)}
  <dl>
    <dt>{t('induction.before')}</dt>
    <dd>{@render value(a.before, b.before)}</dd>
    <dt>{t('induction.after')}</dt>
    <dd>{@render value(a.after, b.after)}</dd>
  </dl>
  {#if ready && same(a.before, b.before) && same(a.after, b.after)}
    <p class={['effect', a.after && EFFECTS[a.effect].slice(10)]}>{t(a.after ? EFFECTS[a.effect] : 'induction.undefined.info')}</p>
  {/if}
{/snippet}

<section>
  <About title={t('induction')} text={t('induction.info')} note={refused ? '' : t('abduction.label')} />
  {#if refused}
    <p role="status">{t(refused)}</p>
  {:else if typeof answer === 'string'}
    <p role="status">{t(`induction.${answer}`)}</p>
  {:else if answer}
    {const { learning, static: still } = $derived(answer)}
    <p class="claim">∴ {props.print(props.conclusion!)}</p>
    {@render result(learning, still)}
    {#if why && !(fixed(learning.before, still.before) && fixed(learning.after, still.after))}
      <p>
        {t('induction.depends.info')}
        {#if !ready}{t('induction.depends.fill')}{/if}
        {#if predicates}{t('induction.depends.cases')}{/if}
      </p>
      {#if predicates && ready}
        {#each ['learning', 'static'] as const as measure (measure)}
          <div class="measure" role="group" aria-label={t(`induction.${measure}`)}>
            <About title={t(`induction.${measure}`)} text={t(`induction.${measure}.info`)} />
            {@render result(answer[measure], answer[measure])}
          </div>
        {/each}
      {/if}
    {/if}
  {/if}
</section>

{#if answer && typeof answer !== 'string' && (quantified || atoms.length)}
  <section>
    <h2>{t('induction.assumed')}</h2>
    {#if quantified}
      <div class="assumed">
        <label for="induction-others">{t('induction.others')}</label>
        <input id="induction-others" inputmode="numeric" autocomplete="off" aria-invalid={!!assumed.others && others === undefined} bind:value={assumed.others} />
      </div>
      <p>{t('induction.others.info')}</p>
    {/if}
    {#each atoms as atom (atom)}
      {const said = $derived(props.print({ op: 'atom', name: atom }))}
      <div class="assumed">
        <label for="induction-{atom}">{said}</label>
        <input
          id="induction-{atom}"
          inputmode="decimal"
          autocomplete="off"
          placeholder="0–100"
          aria-label={t('induction.prior', { a: said })}
          aria-invalid={!!assumed.priors[atom] && prior(atom) === undefined}
          bind:value={() => assumed.priors[atom] ?? '', (text) => (assumed.priors[atom] = text)}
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
  input[aria-invalid='true'] {
    border-color: var(--bad);
  }
</style>
