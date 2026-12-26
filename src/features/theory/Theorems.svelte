<script lang="ts">
  import type { Snippet } from 'svelte'
  import type { Formula, PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import { recheck, type Check, type Theorem } from './library'
  import { shared } from './shared.svelte'

  const props: PanelProps = $props()
  const { print, rows } = $derived(props)
  const block = $derived(props.block as Snippet<[Formula, string]>)

  const theorems = $derived(shared.find(props.theory.name)?.theorems ?? [])
  const axioms = $derived(props.theory.axioms?.map((a) => a.formula) ?? null)
  const key = (f: Formula) => JSON.stringify(f)

  let checks = $state.raw<Record<string, Check>>({})
  let failed = $state(false)
  /** By content, so that other edits do not start the check again. */
  const work = $derived(axioms && JSON.stringify({ logic: props.logic, axioms, theorems }))
  $effect(() => {
    checks = {}
    if (!work) return
    const { check } = props
    const { logic, axioms, theorems } = JSON.parse(work) as { logic: string; axioms: Formula[]; theorems: Theorem[] }
    let live = true
    void (async () => {
      const found: Record<string, Check> = {}
      for (const theorem of theorems) {
        found[key(theorem.formula)] = await recheck(theorem, axioms, logic, check)
        if (!live) return
        checks = { ...found }
      }
    })()
    return () => (live = false)
  })

  const called = (used: Formula[]) =>
    used.map((f) => {
      const axiom = props.theory.axioms?.find((a) => key(a.formula) === key(f))
      return axiom ? rows[axiom.id] : print(f)
    }).join(', ')
  function caption(check: Check | undefined) {
    if (!check) return t('theorem.checking')
    if (check.state === 'ok') return `✓ ${check.used.length ? t('theorem.by', { list: called(check.used) }) : t('theorem.no-axioms')}`
    if (check.state === 'lost') return `✗ ${t('theorem.lost')}`
    return check.state === 'clash' ? `⚠\uFE0E ${t('theorem.clash')}` : `? ${t('status.unknown')}`
  }

  function remove(formula: Formula) {
    failed = !shared.change((all) =>
      all.map((i) => (i.name === props.theory.name ? { ...i, theorems: i.theorems.filter((o) => key(o.formula) !== key(formula)) } : i)),
    )
  }
</script>

{#if theorems.length}
  <h3>{t('theorems')}</h3>
  {#each theorems as { formula } (key(formula))}
    <div class="theorem">
      {@render block(formula, caption(checks[key(formula)]))}
      <button class="quiet" title={t('theorem.delete')} aria-label={t('theorem.delete')} onclick={() => remove(formula)}>×</button>
    </div>
  {/each}
  {#if failed}<p role="alert">{t('shelf.full')}</p>{/if}
{/if}

<style>
  h3 {
    margin: 14px 0 6px;
    color: var(--dim);
    font-size: 16px;
  }
  .theorem {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-bottom: 6px;
  }
  .theorem > :global(.card) {
    flex: 1;
    min-width: 0;
  }
</style>
