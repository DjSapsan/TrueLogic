<script lang="ts">
  import { LIMITS, type Op } from '../contract'
  import { t } from '../i18n/index.svelte'
  import Self from './Block.svelte'
  import type { Editor } from './editor.svelte'
  import { openFor, sameRow, sortAt, sortOf, within, type Draft, type Path, type Sort } from './model'

  interface Props {
    editor: Editor
    draft: Draft
    /** Absent on copies: in the palette and under the pointer. */
    path?: Path
    bracketed?: boolean
    placeholder?: string
    /** What the place is for. */
    sort?: Sort
  }
  const { editor, draft, path, bracketed = false, placeholder, sort = 'formula' }: Props = $props()

  const { connectives, firstOrder } = $derived(editor.language)
  const { op, name } = $derived(draft)
  const symbol = $derived(
    (name && (op === 'atom' || op === 'const' || op === 'pred') ? editor.label(op, name) : name) ?? [...connectives, ...(firstOrder?.quantifiers ?? [])].find((c) => c.op === draft.op)?.symbol ?? firstOrder?.identity,
  )
  const infix = $derived(draft.args?.length === 2 && draft.op !== 'pred' && sortOf(draft.op, 0) !== 'var')
  const last = $derived((draft.args?.length ?? 1) - 1)
  const state = $derived.by(() => {
    if (path === undefined) return ''
    const { drag, selected } = editor
    const own = selected === path ? 'selected' : ''
    if (!drag) return own
    if (drag.from !== undefined && within(path, drag.from)) {
      const { from, over } = drag
      const copies = sortAt(editor.doc, from) === 'var' || over === 'new' || over === 'axiom' || (over && typeof over === 'object' && 'path' in over && !sameRow(over.path, from))
      return path === from && !copies ? 'source' : ''
    }
    if (!drag.over || typeof drag.over !== 'object' || !('path' in drag.over) || drag.over.path !== path) return ''
    const sided = openFor(draft, drag.block).length > 1
    return !sided ? 'over' : drag.over.side ? 'over before' : 'over after'
  })
</script>

{#snippet operand(i: number)}
  {const child = $derived(draft.args![i]!)}
  <Self
    {editor}
    draft={child}
    path={path && `${path}/${i}`}
    sort={sortOf(draft.op, i)}
    bracketed={sortOf(draft.op, i) === 'formula' && child.op !== 'text' && editor.syntax.brackets(draft.op as Op, i, child.op as Op, editor.language)}
  />
{/snippet}

{#snippet sign()}<span class="symbol" title={symbol === name ? undefined : name}>{symbol}</span>{/snippet}

{#if draft.op === 'text' && path === undefined}
  <span class={['slot', sort !== 'formula' && 'term']}>{draft.text}</span>
{:else if draft.op === 'text'}
  {const problem = $derived(editor.problem(path!))}
  <input
    class={['slot', state, sort !== 'formula' && 'term', !path!.includes('/') && 'root']}
    data-path={path}
    value={draft.text}
    {placeholder}
    size={Math.max(1, draft.text!.length)}
    maxlength={LIMITS.chars}
    aria-label={t('slot')}
    aria-invalid={!!problem}
    title={problem && t(`parse.${problem.code}`, { char: problem.char })}
    autocomplete="off"
    autocapitalize="off"
    spellcheck="false"
    enterkeyhint="next"
  />
{:else}
  <span
    class={['block', state, (!draft.args || draft.op === 'pred') && 'atom', draft.op === 'pred' && 'pred', sortOf(draft.op, 0) === 'var' && 'quantified', sort !== 'formula' && 'term']}
    data-path={path}
    {...path !== undefined && {
      role: 'treeitem',
      'aria-selected': editor.selected === path,
      tabindex: path.includes('/') ? -1 : 0,
    }}
  >
    {#if draft.op === 'pred'}
      <span class="part">{@render sign()}<span class="bracket">(</span></span>
      {#each draft.args as _, i (i)}
        <span class="part">{@render operand(i)}<span class="bracket">{i < last ? ',' : ')'}</span></span>
      {/each}
    {:else}
      {#each draft.args ?? [null] as arg, i (i)}
        <span class="part">
          {#if bracketed && !i}<span class="bracket">(</span>{/if}
          {#if infix ? i : !i}{@render sign()}{/if}
          {#if arg}{@render operand(i)}{/if}
          {#if bracketed && i === last}<span class="bracket">)</span>{/if}
        </span>
      {/each}
    {/if}
  </span>
{/if}

<style>
  .block {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    box-sizing: border-box;
    max-width: 100%;
    min-height: calc(var(--tile) + 6px);
    padding: 2px 3px;
    border: 1px solid var(--line);
    border-radius: 9px;
    background: linear-gradient(rgb(255 255 255 / 7%), rgb(255 255 255 / 3%));
    box-shadow:
      inset 0 1px rgb(255 255 255 / 5%),
      0 1px 2px rgb(0 0 0 / 40%);
    cursor: grab;
    touch-action: none;
    user-select: none;
    -webkit-user-select: none;
  }
  /* long formulas break only between parts, so nothing small is left alone on a line */
  .part {
    display: flex;
    align-items: center;
    min-width: 0;
    max-width: 100%;
  }
  .part > :global(.block) {
    min-width: 0;
    min-height: var(--tile);
    margin: 1px;
  }
  @container (min-width: 640px) {
    .quantified {
      flex-wrap: nowrap;
    }
    .quantified > .part:first-child {
      flex: none;
    }
  }
  .symbol {
    flex: none;
    min-width: 0.6em;
    padding: 0 7px;
    color: var(--accent);
    font-size: 1.15em;
    line-height: 1.2;
    text-align: center;
  }
  .atom > .part > .symbol {
    flex: 0 1 auto;
    overflow-wrap: anywhere;
    color: inherit;
    font-size: inherit;
    line-height: inherit;
  }
  @media (max-width: 720px) {
    .symbol {
      padding: 0 5px;
    }
  }
  .pred > .part > .symbol {
    padding-right: 1px;
  }
  .bracket {
    padding: 0 2px;
    color: var(--dim);
  }
  .block.term {
    min-height: calc(var(--tile) - 4px);
    border-radius: 999px;
  }
  /* a hole for a block */
  .slot {
    box-sizing: content-box;
    field-sizing: content;
    min-width: 1.4em;
    max-width: calc(100% - 20px);
    height: calc(var(--tile) - 6px);
    margin: 2px 3px;
    padding: 0 6px;
    border: 1px dashed var(--dim);
    border-radius: 8px;
    text-align: center;
  }
  .slot.term {
    height: calc(var(--tile) - 10px);
    border-radius: 999px;
  }
  span.slot {
    display: inline-block;
    background: rgb(0 0 0 / 25%);
  }
  .root {
    box-sizing: border-box;
    width: 100%;
    max-width: 100%;
    height: calc(var(--tile) + 6px);
    margin: 0;
    padding: 0 12px;
    text-align: left;
  }
  .slot[aria-invalid='true']:not(:focus) {
    border-color: var(--bad);
  }
  .selected,
  .block:focus-visible,
  .slot:focus {
    outline: 2px solid var(--accent);
    outline-offset: 0;
  }
  .source {
    opacity: 0.35;
  }
  .over {
    outline: 2px solid var(--ok);
    background: rgb(95 211 138 / 18%);
  }
  .before {
    box-shadow: -7px 0 0 -1px var(--ok);
  }
  .after {
    box-shadow: 7px 0 0 -1px var(--ok);
  }
</style>
