<script lang="ts">
  import type { ResultProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'

  const { request, response, print, rows: called }: ResultProps = $props()

  /** 2⁶: six atoms are shown at once. */
  const AT_ONCE = 64
  const LETTERS = { T: 'table.t', F: 'table.f', N: 'table.n', B: 'table.b' } as const

  const table = $derived(response.table!)
  const count = $derived(table.columns[0]!.length)
  const premises = $derived(request.premises.length)
  const atoms = $derived(table.heads.length - premises - 1)
  let all = $state(false)

  const rows = $derived(
    Array.from({ length: count }, (_, i) => {
      const cells = table.columns.map((c) => c[i] as keyof typeof LETTERS)
      const holds = (cell: string) => cell === 'T' || cell === 'B'
      return { cells, verdict: !cells.slice(atoms, -1).every(holds) ? '' : holds(cells.at(-1)!) ? 'good' : 'bad' }
    }),
  )
</script>

{#if count > AT_ONCE && !all}
  <button onclick={() => (all = true)}>{t('table.all', { n: count })}</button>
{:else}
  <p>{t('table.caption')}</p>
  <div class="scroll">
    <table>
      <thead>
        <tr>
          {#each table.heads as head, i (i)}
            <th class={[i === atoms && 'edge', i === atoms + premises && 'edge']}>
              {#if i >= atoms}<small>{i < atoms + premises ? called[request.premises[i - atoms]!.id] : '∴'}</small>{/if}
              {print(head)}
            </th>
          {/each}
          <th></th>
        </tr>
      </thead>
      <tbody>
        {#each rows as { cells, verdict }, i (i)}
          <tr class={verdict}>
            {#each cells as cell, j (j)}
              <td class={[cell === 'F' && 'no', (j === atoms || j === atoms + premises) && 'edge']}>{t(LETTERS[cell])}</td>
            {/each}
            <td>{verdict && (verdict === 'good' ? '✓' : '✗')}</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{/if}

<style>
  p {
    margin: 0 0 8px;
    color: var(--dim);
  }
  .scroll {
    max-height: 70dvh;
    overflow: auto;
  }
  table {
    border-collapse: collapse;
    font-size: 18px;
    text-align: center;
  }
  th {
    position: sticky;
    top: 0;
    background: var(--bg);
    font-weight: normal;
    vertical-align: bottom;
  }
  small {
    display: block;
    color: var(--dim);
  }
  th,
  td {
    padding: 4px 12px;
    white-space: nowrap;
  }
  tbody tr {
    border-top: 1px solid var(--line);
    color: var(--dim);
  }
  .edge {
    border-left: 1px solid var(--line);
  }
  .no {
    opacity: 0.6;
  }
  .good,
  .bad {
    color: var(--fg);
  }
  .good {
    background: rgb(95 211 138 / 16%);
  }
  .bad {
    background: rgb(255 128 120 / 20%);
  }
</style>
