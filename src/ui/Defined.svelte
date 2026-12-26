<script lang="ts">
  import { LIMITS, type Formula } from '../contract'
  import { t, type Key } from '../i18n/index.svelte'
  import Card from './Card.svelte'
  import { MOST, PLACES, type Definition } from './define'
  import type { Editor } from './editor.svelte'
  import Icon from './Icon.svelte'
  import Info from './Info.svelte'
  import { slot, type Draft } from './model'

  /** The connectives made by the user, and the form to make them. */
  const { editor }: { editor: Editor } = $props()

  const [p, q] = PLACES.map((name): Formula => ({ op: 'atom', name })) as [Formula, Formula]
  const not = (f: Formula): Formula => ({ op: 'not', args: [f] })
  const READY: Definition[] = [
    { symbol: '⊕', arity: 2, formula: not({ op: 'iff', args: [p, q] }) },
    { symbol: '↑', arity: 2, formula: not({ op: 'and', args: [p, q] }) },
    { symbol: '↓', arity: 2, formula: not({ op: 'or', args: [p, q] }) },
  ]

  const print = (formula: Formula) => editor.syntax.print(formula, editor.logic)
  const applied = (symbol: string, arity: number) => (arity === 1 ? `${symbol}p` : `p ${symbol} q`)
  const readyName = ({ symbol, formula }: Pick<Definition, 'symbol' | 'formula'>) =>
    READY.some((r) => r.symbol === symbol && print(r.formula) === print(formula)) ? t(`connective.${symbol}` as Key) : ''

  /** What is being edited: a connective, or a new one. */
  let form = $state.raw<{ old?: Definition } | null>(null)
  let symbol = $state('')
  let arity = $state<1 | 2>(2)
  let name = $state('')
  let text = $state('')

  function open(old?: Definition) {
    form = { old }
    symbol = old?.symbol ?? ''
    arity = old?.arity ?? 2
    name = old?.name ?? ''
    text = old ? print(old.formula) : ''
  }

  const old = $derived(form?.old)
  // undo can take away what is being edited
  $effect(() => {
    if (old && !editor.defined.includes(old)) form = null
  })
  const sign = $derived(symbol.trim())
  const read = $derived(editor.definition(text, arity, old))
  const problems = $derived([
    ...(sign && !editor.isFree(sign, old) ? [t('connective.taken')] : []),
    ...(text.trim() && !read.ok
      ? [read.code === 'places' ? t('connective.wrong', { places: PLACES.slice(0, arity).join(', ') }) : t(`parse.${read.code}`, { char: read.char })]
      : []),
  ])

  function save() {
    if (!sign || problems.length || !read.ok) return
    const next = { symbol: sign, arity, formula: read.formula, ...(name.trim() && { name: name.trim() }) }
    if (editor.define(next, old)) form = null
  }
</script>

{#if editor.defined.length}
  <div class="cards connectives">
    {#each editor.defined as d (d)}
      {const definition = $derived(print(d.formula))}
      <div class="defined">
        <Card
          {editor}
          block={{ op: d.symbol as Draft['op'], args: Array<Draft>(d.arity).fill(slot) }}
          text={d.symbol}
          name={d.name || readyName(d) || definition}
          info="{applied(d.symbol, d.arity)} := {definition}"
        />
        <button class="icon quiet" title={t('connective.edit', { symbol: d.symbol })} aria-label={t('connective.edit', { symbol: d.symbol })} onclick={() => open(d)}>
          <Icon name="edit" />
        </button>
      </div>
    {/each}
  </div>
{/if}

{#if form}
  <form
    aria-label={t('connective.add')}
    onsubmit={(e) => {
      e.preventDefault()
      save()
    }}
  >
    <div class="line">
      <!-- svelte-ignore a11y_autofocus -->
      <input class="sign" bind:value={symbol} placeholder="#" aria-label={t('connective.symbol')} maxlength="2" autocomplete="off" autofocus />
      <select aria-label={t('connective.places')} bind:value={arity} disabled={!!old && editor.isUsed(old)}>
        {#each [2, 1] as const as n (n)}<option value={n}>{applied(sign || '…', n)}</option>{/each}
      </select>
      <Info text={t('connective.info')} />
    </div>
    <div class="line">
      <span class="dim">:=</span>
      <input class="wide" bind:value={text} placeholder={arity === 1 ? '¬p' : '¬(p ↔ q)'} aria-label={t('connective.definition')} maxlength={LIMITS.chars} autocomplete="off" autocapitalize="off" spellcheck="false" />
    </div>
    <input
      bind:value={name}
      placeholder={(read.ok && readyName({ symbol: sign, formula: read.formula })) || t('connective.name')}
      aria-label={t('connective.name')}
      maxlength="100"
      autocomplete="off"
    />
    {#each problems as problem (problem)}<p role="alert">{problem}</p>{/each}
    <div class="line">
      <button type="submit" disabled={!sign || !read.ok || !!problems.length}>{t('connective.save')}</button>
      <button type="button" onclick={() => (form = null)}>{t('connective.cancel')}</button>
      {#if old}
        <button
          type="button"
          title={t('connective.remove.info')}
          onclick={() => {
            editor.undefine(old)
            form = null
          }}>{t('connective.remove')}</button
        >
      {/if}
    </div>
  </form>
{:else if editor.defined.length < MOST}
  <div class="line more">
    <button class="add" onclick={() => open()}>+ {t('connective.add')}</button>
    {#each READY.filter((r) => editor.isFree(r.symbol)) as ready (ready.symbol)}
      {const title = $derived(t(`connective.${ready.symbol}` as Key))}
      <button class="add" {title} aria-label={title} onclick={() => editor.define(ready)}>{ready.symbol}</button>
    {/each}
  </div>
{/if}

<style>
  .cards {
    display: grid;
    gap: 6px;
    margin-top: 6px;
  }
  .defined {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
  }
  form {
    display: grid;
    gap: 8px;
    margin-top: 8px;
    padding: 10px;
    border: 1px solid var(--line);
    border-radius: 13px;
  }
  .line {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .more {
    margin-top: 6px;
  }
  .sign {
    width: 3em;
    text-align: center;
  }
  .wide {
    flex: 1;
  }
  .add {
    border-style: dashed;
    color: var(--dim);
    font-size: 16px;
  }
</style>
