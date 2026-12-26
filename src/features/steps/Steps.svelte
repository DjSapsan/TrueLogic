<script lang="ts">
  import type { ResultProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import Step from './Step.svelte'
  import Tableau from './Tableau.svelte'

  const { response, print, rows }: ResultProps = $props()
  const root = $derived(response.proof!)
</script>

{#if root.rule === 'omitted'}
  <p>{t('steps.omitted')}</p>
{:else if root.rule === 'countermodel'}
  <p>{root.children[0]!.worlds
      ? t('steps.countermodel.world', { w: root.children[0]!.worlds[0]! })
      : t(root.children.at(-1)!.rule === 'neither' ? 'steps.countermodel.neither' : 'steps.countermodel')}</p>
  {#each root.children as node, i (i)}<Step {node} {print} {rows} label={node.from.length ? '' : '∴'} />{/each}
{:else if root.rule === 'assumption'}
  <p>{t(response.conflict ? 'steps.clash' : 'steps.refutation')}</p>
  <Tableau node={root} {print} />
{:else}
  <Step node={root} {print} {rows} label={response.conflict ? '' : '∴'} start />
{/if}

<style>
  p {
    margin: 0 0 8px;
    color: var(--dim);
  }
</style>
