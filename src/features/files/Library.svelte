<script lang="ts">
  import { onMount } from 'svelte'
  import { i18n, t } from '../../i18n/index.svelte'
  import { chosen, download } from '../../library'
  import { damaged, merge, pack, unpack, update, type Item } from './library'

  interface Props {
    items: Item[]
    problem: string
    open(item: Item): void
    changed(items: Item[]): void
    close(): void
  }
  const { items, problem, open, changed, close }: Props = $props()

  let dialog: HTMLDialogElement
  let query = $state('')
  let removing = $state('')
  let failed = $state('')
  const found = $derived(items.filter((i) => i.name.toLowerCase().includes(query.trim().toLowerCase())))
  const date = $derived(new Intl.DateTimeFormat(i18n.lang, { dateStyle: 'medium' }))
  const day = (at: number) => (Math.abs(at) < 8.64e15 ? date.format(at) : '')

  onMount(() => dialog.showModal())

  function apply(change: (items: Item[]) => Item[]) {
    const next = update(change)
    failed = next ? '' : t('files.full')
    if (next) changed(next)
  }

  async function upload(input: HTMLInputElement) {
    const text = await chosen(input)
    if (text === null) return
    const added = unpack(text)
    if (added) apply((all) => merge(all, added))
    else failed = t('files.unreadable')
  }
</script>

<dialog bind:this={dialog} onclose={close} aria-label={t('files.saved-list')}>
  <header>
    <input type="search" bind:value={query} aria-label={t('files.search')} placeholder={t('files.search')} />
    <button class="icon quiet" title={t('files.close')} aria-label={t('files.close')} onclick={() => dialog.close()}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg></button>
  </header>
  <ul>
    {#each found as item (item.name)}
      <li>
        <button class="name" onclick={() => open(item)}>{item.name}<small>{day(item.at)}</small></button>
        {#if removing === item.name}
          <button class="sure" onclick={() => apply((all) => all.filter((i) => i.name !== item.name))}>{t('files.delete')}</button>
        {:else}
          <button
            class="icon quiet"
            title={t('files.delete')}
            aria-label="{t('files.delete')}: {item.name}"
            onclick={() => (removing = item.name)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 7l10 10M17 7 7 17" /></svg></button
          >
        {/if}
      </li>
    {:else}
      <li class="dim">{t(damaged() ? 'shelf.damaged' : 'files.none')}</li>
    {/each}
  </ul>
  {#if problem || failed}<p role="alert">{failed || problem}</p>{/if}
  <footer>
    <label class="button">
      {t('files.from-file')}
      <input type="file" accept=".json,application/json" onchange={(e) => upload(e.currentTarget)} />
    </label>
    <button disabled={!items.length} onclick={() => download('truelogic.json', pack(items))}>{t('files.to-file')}</button>
  </footer>
</dialog>

<style>
  dialog {
    box-sizing: border-box;
    width: min(560px, 94vw);
    max-height: 80dvh;
    padding: 16px;
    border: 1px solid var(--line);
    border-radius: 16px;
    background: var(--raised);
    color: var(--fg);
  }
  dialog[open] {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  dialog::backdrop {
    background: rgb(0 0 0 / 60%);
  }
  header,
  footer,
  li {
    display: flex;
    align-items: center;
    gap: 8px;
  }
  footer {
    flex-wrap: wrap;
  }
  input[type='search'] {
    flex: 1;
  }
  ul {
    flex: 1;
    min-height: 60px;
    margin: 0;
    padding: 0;
    overflow-y: auto;
    list-style: none;
  }
  .name {
    display: flex;
    flex: 1;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    padding: 8px 12px;
    border-color: transparent;
    background: none;
    overflow-wrap: anywhere;
    text-align: left;
  }
  .name:hover {
    background: rgb(255 255 255 / 6%);
  }
  small {
    flex: none;
  }
  .sure {
    flex: none;
    border-color: var(--bad);
    color: var(--bad);
  }
  li.dim {
    padding: 8px 12px;
  }
</style>
