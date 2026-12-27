<script lang="ts">
  import { wording, type Kind, type Names, type PanelProps, type Wording } from '../../contract'
  import { i18n, t } from '../../i18n/index.svelte'
  import Shelf from '../../library/Shelf.svelte'
  import { library, starter } from './library'

  const { symbols, names, rename, opened, open }: PanelProps = $props()

  let items = $state.raw(library.read())
  const current = $derived(opened || (items.find((i) => JSON.stringify(i.names) === JSON.stringify(names))?.name ?? ''))

  /** Those of the argument first, then what else the dictionary knows. */
  const entries = $derived.by(() => {
    const others = (['atom', 'const', 'pred'] as Kind[])
      .flatMap((kind) => Object.keys(names[kind] ?? {}).map((symbol) => ({ kind, symbol, places: 1 })))
      .filter((o) => /^[a-zA-Z]\d*$/.test(o.symbol) && !symbols.some((s) => s.kind === o.kind && s.symbol === o.symbol))
    return [...symbols, ...others]
  })
  const FORMS = ['is', 'plural', 'are'] as const

  function put(kind: Kind, symbol: string, form: keyof Wording, text: string) {
    const without = <T,>(all: Record<string, T> | undefined, ...keys: string[]) =>
      Object.fromEntries(Object.entries(all ?? {}).filter(([k]) => !keys.includes(k)))
    // “men” and “are men” have no field for a relation and would keep its verb from being used
    const relation = form === 'is' && symbols.some((s) => s.kind === kind && s.symbol === symbol && s.places > 1)
    const rest: Wording = without({ ...names[kind]?.[symbol]?.[i18n.lang] }, form, ...(relation ? ['plural', 'are'] : []))
    const words = text ? { ...rest, [form]: text } : rest
    const languages = { ...without(names[kind]?.[symbol], i18n.lang), ...(Object.keys(words).length && { [i18n.lang]: words }) }
    const all = { ...without(names[kind], symbol), ...(Object.keys(languages).length && { [symbol]: languages }) }
    const next: Names = { ...without(names, kind), ...(Object.keys(all).length && { [kind]: all }) }
    rename(next, `${kind} ${symbol} ${form} ${i18n.lang}`)
  }
</script>

{#snippet field(kind: Kind, symbol: string, form: keyof Wording, label: string, example = '')}
  <input
    value={names[kind]?.[symbol]?.[i18n.lang]?.[form] ?? ''}
    placeholder={wording(names, kind, symbol, i18n.lang)[form] ?? example}
    aria-label={label}
    title={label}
    maxlength="100"
    autocomplete="off"
    oninput={(e) => put(kind, symbol, form, e.currentTarget.value)}
  />
{/snippet}

<Shelf
  {library}
  bind:items
  starters={[starter]}
  {current}
  make={(name) => (Object.keys(names).length ? { name, at: Date.now(), names } : null)}
  open={(item) => {
    rename(item?.names ?? {})
    open(item?.name ?? '')
  }}
  saved={open}
  label={t('panel.dictionary')}
  info={t('dictionary.info')}
  file="truelogic-dictionaries.json"
/>

<ul>
  {#each entries as { kind, symbol, places } (kind + symbol)}
    <li>
      <span class={['symbol', kind]}>{symbol}</span>
      {@render field(kind, symbol, 'name', t('dictionary.name', { symbol }))}
      {#if kind === 'pred'}
        <details>
          <summary>{t('dictionary.sentences')}</summary>
          {#each places > 1 ? (['is'] as const) : FORMS as form (form)}
            {@render field(
              kind,
              symbol,
              form,
              t(`dictionary.${form}.label`, { symbol }),
              t(places > 1 ? 'dictionary.is.relation' : `dictionary.${form}`),
            )}
          {/each}
        </details>
      {/if}
    </li>
  {:else}
    <li class="dim">{t('dictionary.empty')}</li>
  {/each}
</ul>

<style>
  ul {
    display: grid;
    gap: 8px;
    margin: 14px 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
  }
  .symbol {
    display: grid;
    flex: none;
    place-items: center;
    box-sizing: border-box;
    min-width: 34px;
    height: 34px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: var(--face);
  }
  .const {
    border-radius: 999px;
  }
  input {
    flex: 1;
    font-size: 17px;
  }
  details {
    flex-basis: 100%;
    padding-left: 42px;
    font-size: 16px;
  }
  details input {
    display: block;
    width: 100%;
    margin-top: 6px;
  }
  summary {
    color: var(--dim);
  }
</style>
