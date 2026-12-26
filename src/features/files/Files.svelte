<script lang="ts">
  import { tick } from 'svelte'
  import type { ToolProps } from '../../contract'
  import { i18n, t } from '../../i18n/index.svelte'
  import { examples, key } from './examples'
  import { NAME } from '../../library'
  import { decode, encode, put, read, update, type Item } from './library'
  import Library from './Library.svelte'

  const { argument, blank, load }: ToolProps = $props()

  const OPENED = 'truelogic.opened'
  const RECENT = 5

  let items = $state.raw(read())
  let menu = $state<'load' | 'export' | null>(null)
  let part = $state<'paste' | 'name' | 'code' | null>(null)
  let samples = $state(false)
  let library = $state(false)
  let problem = $state('')
  let done = $state('')
  let name = $state('')
  let opened = $state(remembered())
  let corner: HTMLElement
  let field = $state<HTMLInputElement>()

  /** The saved item that “save” writes to. A cleared editor starts something new. */
  const target = $derived(items.some((i) => i.name === opened) ? opened : '')
  const code = $derived(encode(argument))
  const exists = $derived(items.some((i) => i.name === name.trim()))
  $effect(() => {
    if (blank) opened = ''
  })
  $effect(() => {
    try {
      localStorage.setItem(OPENED, opened)
    } catch {
      // storage is blocked
    }
  })

  function remembered() {
    try {
      return localStorage.getItem(OPENED) ?? ''
    } catch {
      return ''
    }
  }

  function toggle(which: 'load' | 'export') {
    menu = menu === which ? null : which
    part = null
    problem = ''
    done = ''
    items = read()
    samples = !items.length
  }

  function finish(message: string) {
    menu = null
    done = message
    setTimeout(() => (done = ''), 2000)
  }

  function open(json: string, from = '') {
    if (!load(json)) {
      problem = t('files.unreadable')
      return false
    }
    opened = from
    menu = null
    library = false
    return true
  }
  const openItem = (item: Item) => open(JSON.stringify(item.argument), item.name)

  function save(as: string) {
    const item: Item = { name: as, at: Date.now(), argument: JSON.parse(argument) }
    const next = update((all) => put(all, item))
    if (!next) {
      problem = t('files.full')
      return
    }
    items = next
    opened = as
    finish(t('files.saved'))
  }

  async function show(which: 'paste' | 'name' | 'code') {
    part = which
    problem = ''
    if (which === 'name') name = target
    await tick()
    field?.focus()
    field?.select()
  }

  async function share() {
    await show('code')
    try {
      await navigator.clipboard.writeText(code)
      done = t('files.copied')
    } catch {
      done = '' // the code is selected, so Ctrl+C works
    }
  }

  function pasted(text: string) {
    problem = ''
    if (!text.trim()) return
    const json = decode(text)
    if (json === null) problem = t('files.unreadable')
    else open(json)
  }
</script>

<svelte:window
  onpointerdown={(e) => {
    if (menu && !corner.contains(e.target as Node)) menu = null
  }}
  onkeydown={(e) => {
    if (e.key !== 'Escape' || !menu) return
    corner.querySelector<HTMLElement>(`[data-menu="${menu}"]`)?.focus()
    menu = null
  }}
/>

<div class="files" bind:this={corner}>
  <span class="done" role="status">{menu ? '' : done}</span>

  <div>
    <button
      class="icon quiet"
      data-menu="load"
      title={t('files.load')}
      aria-label={t('files.load')}
      aria-expanded={menu === 'load'}
      onclick={() => toggle('load')}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11v9h16v-9M12 3v12M7 10l5 5 5-5" /></svg>
    </button>
    {#if menu === 'load'}
      <div class="menu">
        {#each items.slice(0, RECENT) as item (item.name)}
          <button class="item" onclick={() => openItem(item)}>{item.name}</button>
        {/each}
        <button class="item dim" aria-expanded={samples} onclick={() => (samples = !samples)}>
          {samples ? '▾' : '▸'}
          {t('files.examples')}
        </button>
        {#if samples}
          {#each examples as example (example.name)}
            <button class="item sample" title={key(example.names, i18n.lang)} onclick={() => open(example.argument)}>{t(example.name)}</button>
          {/each}
        {/if}
        <div class="pinned">
          <button
            class="action"
            onclick={() => {
              menu = null
              problem = ''
              library = true
            }}>{t('files.all')}</button
          >
          {#if part === 'paste'}
            <input
              bind:this={field}
              aria-label={t('files.code')}
              placeholder={t('files.code')}
              spellcheck="false"
              autocomplete="off"
              oninput={(e) => pasted(e.currentTarget.value)}
            />
          {:else}
            <button class="action" onclick={() => show('paste')}>{t('files.paste')}</button>
          {/if}
          {#if problem}<p role="alert">{problem}</p>{/if}
        </div>
      </div>
    {/if}
  </div>

  <div>
    <button
      class="icon quiet"
      data-menu="export"
      title={t('files.export')}
      aria-label={t('files.export')}
      aria-expanded={menu === 'export'}
      disabled={blank}
      onclick={() => toggle('export')}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 19 19 5M9 5h10v10" /></svg>
    </button>
    {#if menu === 'export'}
      <div class="menu">
        <button class="item" onclick={() => (target ? save(target) : show('name'))}>
          {t('files.save')}{#if target}<small>{target}</small>{/if}
        </button>
        {#if part === 'name'}
          <form
            onsubmit={(e) => {
              e.preventDefault()
              if (name.trim()) save(name.trim())
            }}
          >
            <input bind:this={field} bind:value={name} maxlength={NAME} aria-label={t('files.name')} placeholder={t('files.name')} />
            <button class="action" disabled={!name.trim()}>{t(exists ? 'files.replace' : 'files.save')}</button>
          </form>
        {:else}
          <button class="item" onclick={() => show('name')}>{t('files.save-as')}</button>
        {/if}
        {#if part === 'code'}
          <input bind:this={field} value={code} readonly aria-label={t('files.code')} />
          {#if done}<p class="ok" role="status">{done}</p>{/if}
        {:else}
          <button class="item" onclick={share}>{t('files.share')}</button>
        {/if}
        {#if problem}<p role="alert">{problem}</p>{/if}
      </div>
    {/if}
  </div>
</div>

{#if library}
  <Library {items} {problem} open={openItem} changed={(next) => (items = next)} close={() => (library = false)} />
{/if}

<style>
  .files {
    display: flex;
    align-items: center;
    gap: inherit;
  }
  .files > div {
    position: relative;
  }
  .menu {
    position: absolute;
    top: calc(100% + 6px);
    right: 0;
    display: grid;
    box-sizing: border-box;
    width: 330px;
    max-height: 75dvh;
    padding: 8px;
    overflow-y: auto;
    border: 1px solid var(--line);
    border-radius: 14px;
    background: var(--raised);
    box-shadow: 0 8px 30px rgb(0 0 0 / 50%);
  }
  /* no room below its own button */
  @container (max-width: 560px) {
    .files > div {
      position: static;
    }
    .menu {
      right: 12px;
      width: min(366px, calc(100% - 24px));
    }
  }
  .item {
    padding: 6px 10px;
    overflow: hidden;
    border-color: transparent;
    background: none;
    text-align: left;
    text-overflow: ellipsis;
  }
  .item:hover {
    background: rgb(255 255 255 / 6%);
  }
  .sample {
    padding-left: 30px;
  }
  small {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .action,
  input {
    width: 100%;
    margin-top: 6px;
  }
  form,
  .pinned {
    display: grid;
  }
  .pinned {
    position: sticky;
    bottom: -8px;
    margin: 0 -8px -8px;
    padding: 0 8px 8px;
    background: var(--raised);
  }
  p {
    margin: 6px 10px 2px;
  }
  .ok,
  .done {
    color: var(--ok);
    font-size: 16px;
  }
</style>
