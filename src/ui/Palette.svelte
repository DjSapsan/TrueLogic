<script lang="ts">
  import type { Logic } from '../contract'
  import { has, t, type Key } from '../i18n/index.svelte'
  import Card from './Card.svelte'
  import type { Editor } from './editor.svelte'
  import Defined from './Defined.svelte'
  import Info from './Info.svelte'
  import { slot, type Draft } from './model'

  const { editor }: { editor: Editor } = $props()
  const { logic, syntax } = $derived(editor)

  const connective = ({ op, arity }: Logic['connectives'][number]): Draft =>
    arity ? { op, args: slots(arity) } : { op }
  /** → and ¬ mean something else where truth can grow from world to world. */
  const about = (op: Logic['connectives'][number]['op']) => {
    const own = `op.${op}.info.${logic.frame}`
    return t(has(own) ? own : `op.${op}.info`)
  }
  const slots = (n: number) => Array<Draft>(n).fill(slot)
</script>

<section>
  <div class="head">
    <h2>{t('statements')}</h2>
    <Info text={t('statements.info')} />
  </div>
  <div class="statements">
    {#each editor.letters('atom') as name (name)}
      <Card {editor} block={{ op: 'atom', name }} text={name} />
    {/each}
  </div>
</section>

{#if logic.firstOrder}
  <section>
    <div class="head">
      <h2>{t('predicates')}</h2>
      <Info text={t('predicates.info')} />
    </div>
    <div class="statements">
      {#each editor.predicates as [name, places] (name)}
        <Card {editor} block={{ op: 'pred', name, args: slots(places) }} text="{name}(" />
      {/each}
    </div>
  </section>
  {#each ['const', 'var'] as const as op (op)}
    <section>
      <div class="head">
        <h2>{t(`terms.${op}`)}</h2>
        <Info text={t(`terms.${op}.info`)} />
      </div>
      <div class="statements">
        {#each editor.letters(op) as name (name)}
          <Card {editor} block={{ op, name }} text={name} />
        {/each}
      </div>
    </section>
  {/each}
{/if}

<section class="logic">
  <h3>{t('connectives')}</h3>
  <div class="cards connectives">
    {#each logic.connectives as c (c.op)}
      <Card {editor} block={connective(c)} text={c.symbol} name={t(`op.${c.op}`)} info={about(c.op)} />
    {/each}
  </div>
  <Defined {editor} />
  {#if logic.firstOrder}
    <h3>{t('quantifiers')}</h3>
    <div class="cards connectives">
      {#each logic.firstOrder.quantifiers as { op, symbol } (op)}
        <Card {editor} block={{ op, args: slots(2) }} text={symbol} name={t(`op.${op}`)} info={t(`op.${op}.info`)} />
      {/each}
      <Card
        {editor}
        block={{ op: 'eq', args: slots(2) }}
        text={logic.firstOrder.identity}
        name={t('op.eq')}
        info={t('op.eq.info')}
      />
    </div>
  {/if}
  <h3>{t('laws')}</h3>
  <div class="cards laws">
    {#each logic.laws as law (law)}
      {const text = $derived(syntax.print(law, logic))}
      <Card
        {editor}
        block={law}
        text="({text})"
        name={t(`law.${text}` as Key)}
        info={t(`law.${text}.info` as Key)}
      />
    {:else}
      <p>{t('laws.none')}</p>
    {/each}
  </div>
</section>

<style>
  section {
    margin-bottom: 14px;
  }
  .logic {
    margin: 0;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 14px;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    margin-bottom: 8px;
  }
  h3 {
    margin: 14px 0 6px;
    color: var(--dim);
    font-size: 16px;
  }
  .logic > h3:first-child {
    margin-top: 0;
  }
  p {
    color: var(--dim);
    font-size: 16px;
  }
  .statements {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 300px), 1fr));
    align-items: start;
    gap: 6px;
  }
</style>
