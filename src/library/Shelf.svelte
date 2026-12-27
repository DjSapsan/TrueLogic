<script lang="ts" generics="T extends Item">
  import { tick } from 'svelte'
  import { t } from '../i18n/index.svelte'
  import { chosen, download, NAME, type Item, type Library } from '.'

  /** A drop-down that opens, saves, deletes, imports and exports named things. */
  interface Props {
    library: Library<T>
    items: T[]
    /** Always there, never saved. */
    starters?: T[]
    /** The name of what is open now. */
    current: string
    /** What saving would store; null while it is unfinished. */
    make(name: string): T | null
    open(item: T | null): void
    saved(name: string): void
    label: string
    info: string
    file: string
  }
  let { library, items = $bindable(), starters = [], current, make, open, saved, label, info, file }: Props = $props()

  let shown = $state(false)
  let naming = $state(false)
  let help = $state(false)
  let name = $state('')
  let sure = $state('')
  /** Asked once whether to overwrite what is saved. */
  let overwrite = $state(false)
  let problem = $state('')
  let root: HTMLElement
  let field = $state<HTMLInputElement>()

  const known = $derived(items.find((i) => i.name === current))
  const content = $derived(make(current))
  const isStarter = $derived(!known && !!content && starters.some((s) => library.same(s, content)))
  const offered = $derived(starters.filter((s) => !items.some((i) => i.name === s.name)))
  const changed = $derived(!!content && !isStarter && !(known && library.same(known, content)))
  const wanted = $derived(name.trim())

  function toggle() {
    shown = !shown
    naming = false
    sure = ''
    overwrite = false
    problem = library.damaged() ? t('shelf.damaged') : ''
  }

  function choose(item: T | null) {
    shown = false
    open(item)
  }

  function apply(change: (items: T[]) => T[]) {
    const next = library.update(change)
    problem = next ? '' : t('shelf.full')
    if (next) items = next
    return !!next
  }

  function save(as: string) {
    const item = make(as)
    if (!item || !apply((all) => library.put(all, item))) return
    shown = false
    saved(as)
  }

  async function ask() {
    naming = true
    name = ''
    await tick()
    field?.focus()
  }

  async function add(input: HTMLInputElement) {
    const text = await chosen(input)
    if (text === null) return
    const added = library.unpack(text)
    if (added) apply((all) => library.merge(all, added))
    else problem = t('shelf.unreadable')
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    if (shown && !root.contains(e.target as Node)) shown = false
  }}
  onkeydown={(e) => {
    if (e.key === 'Escape') shown = false
  }}
/>

<div class="shelf" bind:this={root}>
  <button class="current" aria-label={label} aria-expanded={shown} onclick={toggle}>
    <span>{current || t(isStarter ? 'shelf.starter' : 'shelf.none')}</span>
    {#if changed}<small>{t('shelf.unsaved')}</small>{/if}
    ▾
  </button>
  <button class="help" title={info} aria-label={t('details')} aria-expanded={help} onclick={() => (help = !help)}>?</button>
  {#if shown}
    <div class="drop">
      {#if problem}<p role="alert">{problem}</p>{/if}
      {#if known && changed}
        <button
          class={['item', overwrite && 'sure']}
          onclick={() => {
            if (overwrite) save(current)
            overwrite = !overwrite
          }}>{t(overwrite ? 'shelf.replace' : 'shelf.save')} “{current}”</button
        >
      {/if}
      {#if naming}
        <form
          onsubmit={(e) => {
            e.preventDefault()
            if (wanted) save(wanted)
          }}
        >
          <input bind:this={field} bind:value={name} maxlength={NAME} aria-label={t('shelf.name')} placeholder={t('shelf.name')} />
          <button disabled={!wanted}>{t(items.some((i) => i.name === wanted) ? 'shelf.replace' : 'shelf.save')}</button>
        </form>
      {:else}
        <button class="item" disabled={!content} onclick={ask}>+ {t('shelf.save-new')}</button>
      {/if}
      {#each items as item (item.name)}
        <div class="line">
          <button class="item" aria-current={item.name === current} onclick={() => choose(item)}>{item.name}</button>
          <button
            class={['item', sure === item.name && 'sure']}
            title={t('shelf.delete')}
            aria-label="{t('shelf.delete')}: {item.name}"
            onclick={() => {
              if (sure === item.name) apply((all) => all.filter((i) => i.name !== item.name))
              sure = sure === item.name ? '' : item.name
            }}>{sure === item.name ? t('shelf.delete') : '×'}</button
          >
        </div>
      {/each}
      {#if offered.length > 1}<small>{t('shelf.ready')}</small>{/if}
      {#each offered as item (item.name)}
        <button class="item" aria-current={!known && item.name === current} onclick={() => choose(item)}>{item.name || t('shelf.starter')}</button>
      {/each}
      <button class="item dim" onclick={() => choose(null)}>{t('shelf.none')}</button>
      <div class="files">
        <label class="button">
          {t('shelf.import')}
          <input type="file" accept=".json,application/json" onchange={(e) => add(e.currentTarget)} />
        </label>
        <button disabled={!items.length} onclick={() => download(file, library.pack(items))}>{t('shelf.export')}</button>
      </div>
    </div>
  {/if}
  {#if help}<p>{info}</p>{/if}
</div>

<style>
  .shelf {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    margin-bottom: 10px;
    font-size: 17px;
  }
  .current {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 8px;
    height: var(--tile);
    text-align: left;
  }
  .current span {
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .help {
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 50%;
    color: var(--dim);
    font-size: 15px;
    line-height: 1;
  }
  .drop {
    position: absolute;
    top: calc(var(--tile) + 4px);
    right: 30px;
    left: 0;
    z-index: 2;
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    max-height: 40dvh;
    padding: 6px;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--raised);
    box-shadow: 0 8px 30px rgb(0 0 0 / 50%);
  }
  .item {
    flex: none;
    border-color: transparent;
    background: none;
    text-align: left;
  }
  .line,
  form,
  .files {
    display: flex;
    flex: none;
    gap: 6px;
  }
  .line .item:first-child {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  [aria-current='true'] {
    color: var(--accent);
  }
  input:not([type]) {
    flex: 1;
    width: 0;
  }
  .files {
    flex-wrap: wrap;
    margin-top: 4px;
    padding-top: 6px;
    border-top: 1px solid var(--line);
    font-size: 16px;
  }
  p {
    flex-basis: 100%;
    color: var(--dim);
    font-size: 16px;
  }
  .drop > small {
    flex: none;
    padding: 6px 12px 0;
  }
  .drop p {
    flex: none;
    padding: 4px 12px;
  }
  .sure {
    border-color: var(--bad);
    color: var(--bad);
  }
</style>
