<script lang="ts">
  import Block from './Block.svelte'
  import { t } from '../i18n/index.svelte'
  import type { Editor } from './editor.svelte'
  import Info from './Info.svelte'
  import { isTerm, lacks, type Draft } from './model'
  import { dragBlock } from './pointer'

  interface Props {
    editor: Editor
    block: Draft
    /** What a click adds to a text being typed. */
    text: string
    name?: string
    info?: string
  }
  const { editor, block, text, name, info }: Props = $props()
  const barred = $derived(lacks(editor.logic, block))
</script>

<div class={['card', name && 'named']}>
  <button
    class="take"
    disabled={!!barred}
    onpointerdown={(e) => {
      if (!barred) dragBlock(e, editor, block)
    }}
    onclick={(e) => {
      editor.insert(block, text)
      if ((e as unknown as PointerEvent).pointerType !== 'touch') editor.focus()
    }}
  >
    <Block {editor} draft={block} sort={isTerm(block) ? 'term' : 'formula'} />
    {#if name}<span class="name">{barred ? t(`parse.${barred}`) : name}</span>{/if}
  </button>
  {#if info}<Info text={info} />{/if}
</div>

<style>
  .card {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
  }
  .named {
    padding: 5px 10px 5px 5px;
    border: 1px solid var(--line);
    border-radius: 13px;
    background: var(--face);
    transition: border-color 0.12s;
  }
  .named:hover {
    border-color: var(--dim);
  }
  .take {
    display: flex;
    flex: 1;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    padding: 0;
    border: none;
    border-radius: 9px;
    background: none;
    text-align: left;
    cursor: grab;
    user-select: none;
    -webkit-user-select: none;
  }
  .card :global(.slot) {
    min-width: 0.7em;
  }
</style>
