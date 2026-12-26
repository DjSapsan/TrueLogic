<script lang="ts">
  import type { Formula, Proof } from '../../contract'
  import { t, type Key } from '../../i18n/index.svelte'
  import Self from './Step.svelte'

  interface Props {
    node: Proof
    print(formula: Formula): string
    /** What the premises are called, by id. */
    rows: Record<string, string>
    label?: string
    start?: boolean
  }
  const { node, print, rows, label = '', start = false }: Props = $props()

  // svelte-ignore state_referenced_locally
  let open = $state(start)
  const value = $derived((['true', 'false', 'neither', 'both', 'not-true'] as const).find((v) => v === node.rule))
  const rule = $derived(value || node.rule === 'premise' ? '' : t(`rule.${node.rule}` as Key))
  const tag = $derived(node.from.map((id) => rows[id]).join(', ') || label)
</script>

{#snippet line()}
  {#if tag}<span class="dim">{tag}</span>{/if}
  {#if node.worlds}<span class="dim">{node.worlds[0]}:</span>{/if}
  <span>{print(node.formulas[0]!)}</span>
  {#if value}<span class={value}>= {t(value === 'not-true' ? 'steps.not-true' : value)}</span>{/if}
{/snippet}

<div class="step">
  {#if node.children.length}
    <button title={rule || undefined} aria-expanded={open} onclick={() => (open = !open)}>
      <span class="dim">{open ? '▾' : '▸'}</span>
      {@render line()}
    </button>
    {#if open}
      {#if rule}<span class="dim">{rule}</span>{/if}
      <div class="inner">
        {#each node.children as child, i (i)}<Self node={child} {print} {rows} />{/each}
      </div>
    {/if}
  {:else}
    <span class="leaf" title={rule || undefined}>{@render line()}</span>
  {/if}
</div>

<style>
  .step {
    margin: 4px 0;
  }
  button {
    padding: 2px 10px;
    text-align: left;
  }
  .leaf {
    display: inline-block;
    padding: 3px 11px;
  }
  .inner {
    margin-left: 14px;
    padding-left: 12px;
    border-left: 1px solid var(--line);
  }
  .true {
    color: var(--ok);
  }
  .false,
  .not-true {
    color: var(--bad);
  }
  .neither,
  .both {
    color: var(--warn);
  }
</style>
