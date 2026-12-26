<script lang="ts">
  import type { Formula, Proof } from '../../contract'
  import { t, type Key } from '../../i18n/index.svelte'
  import Self from './Tableau.svelte'

  const { node, print }: { node: Proof; print(formula: Formula): string } = $props()

  /** The lines up to the next split. */
  const lines = $derived.by(() => {
    const all = [node]
    while (all.at(-1)!.children.length === 1) all.push(all.at(-1)!.children[0]!)
    return all
  })
  const cases = $derived(lines.at(-1)!.children)
  let open = $state<Record<number, boolean>>({})
  const text = ({ formulas, signs, worlds }: Proof, i: number) => (worlds ? `${worlds[i]}: ` : '') + print(formulas[i]!) + (signs?.[i] === false ? ` — ${t('steps.not-true')}` : '')
  const source = (from: string[]) => (from.length ? `← ${from.join(', ')}` : '')
</script>

{#each lines as line, i (i)}
  {const rule = $derived(line.rule === 'assumption' ? '' : t(`rule.${line.rule}` as Key))}
  {#if line.closed}
    <div class="line closed" title={rule}>✗ {rule} <span class="dim">{source(line.from)}</span></div>
  {/if}
  {#each line.formulas as _, j (j)}
    <div class="line" title={rule || undefined}>
      <span class="dim">{line.ids![j]}.</span>
      {text(line, j)} <span class="dim">{source(line.from)}</span>
    </div>
  {/each}
{/each}
{#each cases as child, i (i)}
  <div>
    <button aria-expanded={!!open[i]} onclick={() => (open[i] = !open[i])}>
      <span class="dim">{open[i] ? '▾' : '▸'} {t('steps.case', { n: i + 1 })}</span>
      {child.formulas.map((_, j) => text(child, j)).join(', ')}
    </button>
    {#if open[i]}<div class="inner"><Self node={child} {print} /></div>{/if}
  </div>
{/each}

<style>
  .line {
    padding: 2px 0;
  }
  .closed {
    color: var(--ok);
  }
  button {
    margin: 4px 0;
    padding: 2px 10px;
    text-align: left;
  }
  .inner {
    margin-left: 14px;
    padding-left: 12px;
    border-left: 1px solid var(--line);
  }
</style>
