<script lang="ts">
  import { onMount, type Component } from 'svelte'
  import { called, type AxiomProps, type Feature, type Formula, type Logic, type PanelProps, type PanelTab, type Request, type Response, type ResultProps, type ResultView, type Solve, type Syntax, type ToolProps } from '../contract'
  import { i18n, languages, t, type Key, type Lang } from '../i18n/index.svelte'
  import './base.css'
  import Block from './Block.svelte'
  import Card from './Card.svelte'
  import { Editor } from './editor.svelte'
  import Icon from './Icon.svelte'
  import Info from './Info.svelte'
  import { get, isSlot, isTerm, pack, unpack, within, type Doc, type Draft } from './model'
  import Palette from './Palette.svelte'
  import { dragBlock, dragEdge, dragRow } from './pointer'

  interface Props {
    logics: Logic[]
    syntax: Syntax
    solve: Solve
    /** For questions besides the main one. */
    check: Solve
    /** For theorems, which are shown next to other panels. */
    recheck: Solve
    features: Feature[]
  }
  const { logics, syntax, solve, check, recheck, features }: Props = $props()
  const views = $derived(features.filter((f) => f.kind === 'result'))
  const tools = $derived(features.filter((f) => f.kind === 'corner'))
  const tabs = $derived(features.filter((f) => f.kind === 'panel' || f.kind === 'theory'))
  const theory = $derived(features.find((f) => f.kind === 'theory'))
  let tab = $state<PanelTab['id'] | 'theory' | 'blocks'>('blocks')
  const panel = $derived(tabs.find((p) => p.id === tab))

  const STORE = 'truelogic.argument'
  const store = (use: () => string | null | void) => {
    try {
      return use() ?? null
    } catch {
      return null // storage can be blocked or full; the app works without it
    }
  }

  const OPENED = 'truelogic.opened'
  const saved = store(() => localStorage.getItem(STORE))
  // svelte-ignore state_referenced_locally
  if (saved && !unpack(saved, logics))
    store(() => {
      localStorage.removeItem(STORE) // makes room for the copy
      localStorage.setItem(`${STORE}.damaged`, saved)
    })
  // svelte-ignore state_referenced_locally
  const editor = new Editor(logics, syntax, saved, store(() => localStorage.getItem(OPENED)))
  const argument = $derived(pack(editor))
  let unsaved = $state(false)
  $effect(() => {
    const [work, opened] = [argument, JSON.stringify(editor.opened)]
    const done = store(() => {
      // never the names of one argument next to another, wherever this stops
      localStorage.removeItem(OPENED)
      localStorage.setItem(STORE, work)
      localStorage.setItem(OPENED, opened)
      return 'done'
    })
    unsaved = !done
  })

  const NAMED = 'truelogic.named'
  editor.named = store(() => localStorage.getItem(NAMED)) === 'true'
  $effect(() => {
    const named = String(editor.named)
    store(() => localStorage.setItem(NAMED, named))
  })

  type Side = 'left' | 'right'
  /** Smallest, first and largest width. */
  const RANGE = { left: [160, 220, 420], right: [250, 390, 720] } as const
  const WIDTHS = 'truelogic.panels'
  const fit = (side: Side, width: number) =>
    Math.round(Math.max(RANGE[side][0], Math.min(width, RANGE[side][2], innerWidth * 0.48)))
  const [left, right] = (store(() => localStorage.getItem(WIDTHS)) ?? '').split(' ').map(Number)
  const widths = $state({ left: fit('left', left || RANGE.left[1]), right: fit('right', right || RANGE.right[1]) })
  let menuOpen = $state(false)
  const KEYS = [
    ['Shift+Enter', 'keys.premise'],
    ['Enter', 'keys.edit'],
    ['← ↑ ↓ →', 'keys.select'],
    ['Delete', 'keys.delete'],
    ['Alt+↑ ↓', 'keys.move'],
    ['Ctrl+Z', 'undo'],
    ['Ctrl+Y', 'redo'],
  ] as const
  let blocksOpen = $state(true)
  function resize(side: Side, width: number) {
    widths[side] = fit(side, width)
    store(() => localStorage.setItem(WIDTHS, `${widths.left} ${widths.right}`))
  }

  const count = $derived(editor.axioms.length)
  const premises = $derived(editor.doc.slice(0, -1))
  const rows = $derived(
    Object.fromEntries(premises.map((r, i) => [r.id, i < count ? called(r.label, i18n.lang) || t('axiom', { n: i + 1 }) : t('premise', { n: i - count + 1 })])),
  )
  const conclusion = $derived(editor.doc.at(-1)!)

  const fault = $derived(editor.fault)
  let answered = $state.raw<{ request: Request; response: Response } | null>(null)
  const response = $derived(answered?.response)
  /** No answer yet after a while. */
  let waiting = $state(false)
  let asked = 0
  /** By content, so that naming an axiom does not ask again. */
  const question = $derived.by(() => {
    const { formulas, doc, logic } = editor
    if (!formulas || fault) return ''
    const premises = formulas.slice(0, -1).map((formula, i) => ({ id: doc[i]!.id, formula }))
    return JSON.stringify({ logic: logic.id, premises, conclusion: formulas.at(-1)! } satisfies Omit<Request, 'v' | 'id'>)
  })
  $effect(() => {
    const id = String(++asked)
    waiting = false
    if (!question) {
      answered = null
      return
    }
    const request: Request = { v: 1, id, ...JSON.parse(question) }
    const late = setTimeout(() => {
      answered = null
      waiting = true
    }, 150)
    void solve(request).then((r) => {
      clearTimeout(late)
      if (id !== String(asked)) return
      answered = { request, response: r }
      waiting = false
    })
    return () => clearTimeout(late)
  })
  const mark = { valid: '✓', invalid: '✗', unknown: '?', error: '!' }
  const conflict = $derived(response?.conflict ?? [])
  const outcome = $derived(conflict.length ? 'conflict' : response?.status)
  const labels = (ids: string[]) =>
    premises.flatMap((r) => (ids.includes(r.id) ? [rows[r.id]] : [])).join(', ')
  const NOTES = [
    'random-search',
    'classically-valid',
    'tautological-conclusion',
    'needless-premises',
    'existential-import',
    'affirming-consequent',
    'denying-antecedent',
    'affirming-disjunct',
  ] as const
  /** An axiom is there for other arguments too, so only premises are worth a note. */
  const needless = $derived((response?.needless ?? []).filter((id) => !editor.axioms.some((r) => r.id === id)))
  const notes = $derived(NOTES.filter((code) => response?.warnings.includes(code) && (code !== 'needless-premises' || needless.length)))
  const reasons = $derived(response ? views.filter((v) => v.shows(response)) : [])
  /** Stays as it is while the argument is edited. */
  const expanded = $state<Partial<Record<ResultView['id'], boolean>>>({})
  const { print, label } = editor
  const detail = $derived.by(() => {
    if (!response) return ''
    if (conflict.length) {
      return t(conflict.length > 1 ? 'conflict.many' : 'conflict.one', { list: labels(conflict) })
    }
    const { error, warnings } = response
    return [...warnings, error]
      .filter((code) => code?.startsWith('limit-') || code === 'consistency-unknown' || code === error)
      .flatMap((code) => (code ? t(`code.${code}` as Key) : []))
      .join(', ')
  })

  onMount(() => {
    if (matchMedia('(pointer: fine)').matches) editor.focusNow()
  })

  const pathOf = (e: Event) => (e.target as HTMLElement).dataset?.path

  function onpointerdown(e: PointerEvent) {
    const path = (e.target as Element).closest<HTMLElement>('[data-path]')?.dataset.path
    const block = path && get(editor.doc, path)
    if (block && block.op !== 'text') dragBlock(e, editor, block, path)
  }

  function onfocusin(e: FocusEvent) {
    editor.selected = pathOf(e) ?? editor.selected
  }

  function onfocusout(e: FocusEvent) {
    // keep the text open while the user is in another window
    if (pathOf(e) !== undefined && e.target instanceof HTMLInputElement && document.hasFocus()) editor.commit()
  }

  function oninput(e: Event) {
    const path = pathOf(e)
    if (path === undefined) return
    const input = e.target as HTMLInputElement
    editor.type(path, input.value)
    if (editor.full) input.value = get(editor.doc, path)?.text ?? '' // nothing is cut off silently
  }

  function onkeydown(e: KeyboardEvent) {
    if (e.isComposing || editor.drag) return
    // fields and dialogs outside the argument have their own keys
    if ((e.target instanceof HTMLInputElement && pathOf(e) === undefined) || (e.target as Element).closest('dialog')) return
    const altGraph = e.getModifierState('AltGraph')
    if ((e.ctrlKey || e.metaKey) && !altGraph) {
      // by position when the layout is not Latin
      const letter = /^[a-z]$/i.test(e.key) ? e.key.toLowerCase() : e.code.replace('Key', '').toLowerCase()
      if (letter !== 'z' && letter !== 'y') return
      if (letter === 'y' || e.shiftKey) editor.redo()
      else editor.undo()
    } else {
      const target = e.target as HTMLElement
      const row = target.closest<HTMLElement>('[data-row]')?.dataset.row
      if (e.altKey && row && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
        const at = editor.doc.findIndex((r) => r.id === row)
        editor.moveRow(row, e.key === 'ArrowUp' ? at - 1 : at + 2)
      } else {
        const path = pathOf(e) ?? (target === document.body ? editor.selected : undefined)
        if (path === undefined || !press(e, path, altGraph)) return
      }
    }
    e.preventDefault()
    editor.focus()
  }

  /** Returns whether the key was used up. */
  function press(e: KeyboardEvent, path: string, altGraph: boolean): boolean {
    const draft = get(editor.doc, path)
    const typing = draft?.op === 'text'
    const input = e.target instanceof HTMLInputElement ? e.target : null
    switch (e.key) {
      case 'Enter':
        if (e.shiftKey) editor.addBy()
        else if (typing) editor.enter(path)
        else editor.edit(path)
        return true
      case 'F2':
        if (!typing) editor.edit(path)
        return !typing
      case 'Backspace':
      case 'Delete':
        if (typing && !isSlot(draft)) return false
        if (!e.repeat) editor.erase(path)
        return true
      case 'ArrowUp':
      case 'ArrowDown':
        editor.stepRow(e.key === 'ArrowUp' ? -1 : 1)
        return true
      case 'ArrowLeft':
        if (input?.selectionEnd) return false
        editor.step(-1)
        return true
      case 'ArrowRight':
        if (input && input.selectionStart! < input.value.length) return false
        editor.step(1)
        return true
    }
    if (e.key.length !== 1 || e.key === ' ' || (e.altKey && !altGraph && e.key <= '~')) return false
    if (typing) {
      // focus arrives before the character does, so nothing is lost
      if (!input) editor.focusNow()
      return false
    }
    editor.typeOver(path, e.key)
    return true
  }

  const over = $derived(editor.drag?.over)
  const place = $derived(over && typeof over === 'object' && 'row' in over ? over : null)
  const lands = (row: number, axiom: boolean) => place?.row === row && place.axiom === axiom
</script>

<svelte:window
  {onpointerdown}
  {onfocusin}
  {onfocusout}
  {oninput}
  {onkeydown}
  onmousedown={(e) => {
    // clicking a button leaves the keyboard with the formula being typed
    if ((e.target as Element).closest('button')) e.preventDefault()
  }}
  ondblclick={(e) => {
    const path = (e.target as Element).closest<HTMLElement>('[data-path]')?.dataset.path
    if (path === undefined || get(editor.doc, path)?.op === 'text') return
    editor.edit(path)
    editor.focus()
  }}
/>

{#snippet edge(side: Side)}
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div
    class="edge"
    role="separator"
    aria-orientation="vertical"
    aria-label={t('panel.resize')}
    aria-valuenow={widths[side]}
    aria-valuemin={RANGE[side][0]}
    aria-valuemax={RANGE[side][2]}
    tabindex="0"
    onmousedown={(e) => e.preventDefault()}
    onpointerdown={(e) => {
      const from = widths[side]
      dragEdge(e, (dx) => resize(side, from + (side === 'left' ? dx : -dx)))
    }}
    onkeydown={(e) => {
      const dx = { ArrowLeft: -20, ArrowRight: 20 }[e.key]
      if (dx) resize(side, widths[side] + (side === 'left' ? dx : -dx))
    }}
  ></div>
{/snippet}

{#snippet formula(row: Doc[number], placeholder?: string)}
  {const problem = $derived(within(editor.flagged, row.id) ? editor.problem(editor.flagged) : null)}
  <div class="formula" role={row.draft.op === 'text' ? undefined : 'tree'}>
    <Block {editor} draft={row.draft} path={row.id} {placeholder} />
    {#if problem}<p class="problem" role="alert">{t(`parse.${problem.code}`, { char: problem.char })}</p>{/if}
    {#if fault && editor.doc[fault.at] === row}<p class="problem" role="alert">{t(`fault.${fault.code}`, { name: fault.name })}</p>{/if}
  </div>
{/snippet}

{#snippet line(row: Doc[number], i: number)}
  <div
    class={['row', lands(i, !!row.axiom) && 'place']}
    data-row={row.id}
    data-premise
    role="group"
    aria-label={rows[row.id]}
  >
    <button
      class={['label', 'handle', conflict.includes(row.id) && 'clash']}
      title={t('premise.move')}
      onpointerdown={(e) => dragRow(e, editor, row.id)}
      onclick={() => {
        editor.selected = row.id
        editor.focus()
      }}>{row.axiom ? t('axiom', { n: i + 1 }) : rows[row.id]}</button
    >
    {#if row.axiom}
      {const finished = $derived(editor.premises.find((p) => p.id === row.id))}
      {const Sentence = $derived(theory?.axiom as Component<AxiomProps>)}
      <div class="axiom">
        <input
          class="name"
          value={row.label?.[i18n.lang] ?? ''}
          placeholder={called(row.label, i18n.lang) || t('axiom.name')}
          aria-label="{t('axiom.name')}: {t('axiom', { n: i + 1 })}"
          maxlength="100"
          autocomplete="off"
          oninput={(e) => editor.nameAxiom(row.id, e.currentTarget.value)}
        />
        {@render formula(row)}
        {#if theory && finished}<Sentence formula={finished.formula} names={editor.names} />{/if}
      </div>
    {:else}
      {@render formula(row)}
    {/if}
    <div class="actions">
      <button
        class="icon quiet copy"
        title={t('premise.duplicate')}
        aria-label={t('premise.duplicate')}
        onclick={() => {
          editor.duplicate(row.id)
          editor.focus()
        }}><Icon name="copy" /></button
      >
      <button
        class="icon quiet"
        title={t('premise.remove')}
        aria-label={t('premise.remove')}
        onclick={() => {
          editor.remove(row.id)
          editor.focus()
        }}><Icon name="close" /></button
      >
    </div>
  </div>
{/snippet}

{#snippet toggle(name: 'menu' | 'panel', open: boolean, flip: () => void)}
  <button class="icon quiet" title={t(name)} aria-label={t(name)} aria-expanded={open} onclick={flip}><Icon {name} /></button>
{/snippet}

{#snippet block(f: Formula, name: string)}
  <Card {editor} block={f as Draft} text="({editor.syntax.print(f, editor.logic)})" {name} />
{/snippet}

{#snippet feature(component: unknown, solver = check)}
  {const Part = $derived(component as Component<PanelProps>)}
  <Part
    logic={editor.logic.id}
    symbols={editor.symbols}
    names={editor.names}
    rename={(names, typing) => editor.rename(names, typing)}
    theory={{ name: editor.theory, axioms: editor.finishedAxioms }}
    adopt={(theory) => editor.adopt(theory)}
    nameTheory={(name) => editor.nameTheory(name)}
    started={editor.started}
    opened={editor.opened.dictionary}
    open={(name) => editor.setOpened('dictionary', name)}
    premises={editor.premises}
    unfinished={editor.unfinished}
    conclusion={editor.conclusion}
    add={(premises, conclusion) => editor.build(premises, conclusion)}
    assume={(formula, value) => editor.assume(formula, value)}
    {answered}
    {print}
    spell={(formula) => editor.syntax.print(formula, editor.logic)}
    parse={editor.read}
    {rows}
    check={solver}
    {block}
  />
{/snippet}

{#snippet addAxiom()}
  <button
    class={['add', over === 'axiom' && 'over', lands(count, true) && 'place']}
    data-axiom
    onclick={() => {
      editor.add(undefined, true)
      editor.focus()
    }}>+ {t('axiom.add')}</button
  >
{/snippet}

<div class="app">
  {#if menuOpen}
    <aside class="panel menu" style:--width="{widths.left}px" aria-label={t('menu')}>
      <h1>TrueLogic</h1>
      <select aria-label={t('language')} value={i18n.lang} onchange={(e) => (i18n.lang = e.currentTarget.value as Lang)}>
        {#each Object.entries(languages) as [id, name] (id)}<option value={id}>{name}</option>{/each}
      </select>
      <dl>
        {#each KEYS as [keys, name] (keys)}<dt>{keys}</dt><dd>{t(name)}</dd>{/each}
      </dl>
    </aside>
    {@render edge('left')}
  {/if}

  <div class="centre">
    <header>
      <div>{@render toggle('menu', menuOpen, () => (menuOpen = !menuOpen))}</div>
      <div class="tools">
        <button class="icon" title={t('undo')} aria-label={t('undo')} disabled={!editor.canUndo} onclick={() => editor.undo()}><Icon name="undo" /></button>
        <button class="icon" title={t('redo')} aria-label={t('redo')} disabled={!editor.canRedo} onclick={() => editor.redo()}><Icon name="redo" /></button>
        <button
          class="icon wordy"
          title={t('clear')}
          disabled={editor.isBlank}
          onclick={() => {
            editor.clear()
            editor.focus()
          }}><Icon name="clear" /><span>{t('clear')}</span></button
        >
        {#if editor.isNamed}
          <button class="icon wordy" title={t('names')} aria-pressed={editor.named} onclick={() => (editor.named = !editor.named)}>
            <Icon name="names" /><span>{t('names')}</span>
          </button>
        {/if}
      </div>
      <div class="corner">
        {#each tools as { component } (component)}
          {const Tool = $derived(component as Component<ToolProps>)}
          <Tool
            {argument}
            blank={editor.isBlank}
            load={(saved) => {
              const loaded = editor.load(saved)
              if (loaded) editor.focus()
              return loaded
            }}
            opened={editor.opened.file}
            open={(name) => editor.setOpened('file', name)}
          />
        {/each}
        {@render toggle('panel', blocksOpen, () => (blocksOpen = !blocksOpen))}
      </div>
    </header>
    <main>
      {#if editor.full}<p class="full" role="alert">{t('code.limit-nodes')}</p>{/if}
      {#if unsaved && !editor.isBlank}<p class="full dim" role="status">{t('files.full')}</p>{/if}
      <div class="premises">
        <div class={['theory', count && 'boxed']} role="group" aria-label={t('theory')}>
          <div class="title">
            {#if count}
              <span>{t('theory')}{editor.theory && `: ${editor.theory}`}</span>
              <button class="fold quiet" aria-expanded={editor.open} disabled={editor.stuck} onclick={() => editor.fold()}>
                {t('axioms', { n: count })} {editor.open ? '▾' : '▸'}
              </button>
            {:else}
              {@render addAxiom()}
            {/if}
          </div>
          {#if count && editor.open}
            {#each editor.axioms as row, i (row.id)}{@render line(row, i)}{/each}
            {@render addAxiom()}
            {#if theory}{@render feature(theory.theorems, recheck)}{/if}
          {/if}
        </div>
        {#each premises.slice(count) as row, i (row.id)}{@render line(row, i + count)}{/each}
        <button
          class={['add premise', over === 'new' && 'over', lands(premises.length, false) && 'place']}
          data-new
          title={t('premise.key')}
          onclick={() => {
            editor.add()
            editor.focus()
          }}>+ {t('premise.add')}</button
        >
      </div>

      <div class="judged">
        <div class={['field', outcome, editor.selected === conclusion.id && 'target']} data-row={conclusion.id} role="group" aria-label={t('conclusion')}>
          <span class="therefore" title={t('conclusion')}>∴</span>
          {@render formula(conclusion, t('conclusion'))}
          {#if !isSlot(conclusion.draft)}
            <button
              class="icon quiet wipe"
              title={t('conclusion.clear')}
              aria-label={t('conclusion.clear')}
              onclick={() => {
                editor.erase(conclusion.id)
                editor.focus()
              }}><Icon name="close" /></button
            >
          {/if}
        </div>
        <div class="verdict">
          <output class={outcome}>
            {#if response}
              <strong>
                {#if conflict.length}⚠&#xFE0E; {t('conflict')}{:else}{mark[response.status]} {t(`status.${response.status}`)}{/if}
              </strong>
              {#if detail}<span>{detail}</span>{/if}
            {:else if waiting}
              <strong class="wait">…</strong>
            {/if}
          </output>
          {#if theory}{@render feature(theory.verdict)}{/if}
          {#each notes as code (code)}
            <div class="note">
              <span>{t(`note.${code}`, { list: labels(needless) })}</span>
              <Info text={t(`note.${code}.info`)} />
            </div>
          {/each}
        </div>
      </div>

      {#if answered && reasons.length}
        <div class="reasons">
          {#each reasons as { id } (id)}
            <button aria-expanded={!!expanded[id]} onclick={() => (expanded[id] = !expanded[id])}>
              {expanded[id] ? '▾' : '▸'}
              {t(`view.${id}`)}
            </button>
          {/each}
        </div>
        {#each reasons as { id, component } (id)}
          {const View = $derived(component as Component<ResultProps>)}
          {#if expanded[id]}
            <section class="reason" aria-label={t(`view.${id}`)}>
              {#key answered}<View {...answered} {print} {label} {rows} axioms={editor.axioms.map((r) => r.id)} names={editor.names} />{/key}
            </section>
          {/if}
        {/each}
      {/if}
    </main>
  </div>

  {#if blocksOpen}
    {@render edge('right')}
    <aside class="panel blocks" style:--width="{widths.right}px" aria-label={t('panel')}>
      <div class="head">
        <select aria-label={t('logic')} value={editor.logic.id} onchange={(e) => editor.use(e.currentTarget.value)}>
          {#each logics as logic (logic.id)}
            <option value={logic.id} disabled={!editor.allowedIn(logic)}>{t(`logic.${logic.id}` as Key)}</option>
          {/each}
        </select>
        <Info text={t(`logic.${editor.logic.id}.info` as Key)} />
      </div>
      {#if tabs.length}
        <div class="tabs">
          <button aria-pressed={!panel} onclick={() => (tab = 'blocks')}>{t('blocks')}</button>
          {#each tabs as item (item.id)}
            {const id = $derived(item.id)}
            <button aria-pressed={tab === id} disabled={item.kind === 'panel' && item.shows?.(editor.logic.id, response) === false} onclick={() => (tab = id)}>{t(`panel.${id}`)}</button>
          {/each}
        </div>
      {/if}
      <div class="body">
        {#if panel}
          {@render feature(panel.component)}
        {:else}
          <Palette {editor} />
        {/if}
      </div>
    </aside>
  {/if}
</div>

{#if editor.drag}
  <div class={['ghost', over === 'out' && 'out']} style:left="{editor.drag.x}px" style:top="{editor.drag.y}px" inert>
    <Block {editor} draft={editor.drag.block} sort={isTerm(editor.drag.block) ? 'term' : 'formula'} />
  </div>
{/if}

<style>
  .app {
    display: flex;
    align-items: flex-start;
  }

  .panel {
    position: sticky;
    top: 0;
    display: flex;
    flex: none;
    flex-direction: column;
    gap: 12px;
    box-sizing: border-box;
    width: var(--width);
    max-width: 48vw;
    height: 100dvh;
    padding: 12px var(--pad) 0;
    --pad: 14px;
  }
  h1 {
    color: var(--dim);
    font-size: 20px;
    font-weight: normal;
    line-height: var(--tile);
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 4px 12px;
    margin: 6px 0 0;
    color: var(--dim);
    font-size: 15px;
  }
  dt {
    color: var(--fg);
    white-space: nowrap;
  }
  dd {
    margin: 0;
  }
  .head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
  }
  .head select {
    flex: 1;
    height: var(--tile);
  }
  .tabs {
    display: grid;
    grid-template-columns: repeat(3, 1fr);
    border-bottom: 1px solid var(--line);
  }
  .tabs button {
    padding: 4px 8px;
    border: none;
    border-bottom: 2px solid transparent;
    border-radius: 0;
    background: none;
    color: var(--dim);
    font-size: 18px;
  }
  .tabs button[aria-pressed='true'] {
    border-bottom-color: var(--accent);
  }
  .body {
    flex: 1;
    min-height: 0;
    margin: 0 calc(-1 * var(--pad));
    padding: 4px var(--pad) 14px;
    overflow-y: auto;
  }
  .edge {
    position: sticky;
    top: 0;
    flex: none;
    width: 9px;
    height: 100dvh;
    background: linear-gradient(var(--line), var(--line)) center / 1px 100% no-repeat;
    cursor: col-resize;
    touch-action: none;
  }
  .edge:hover,
  .edge:focus-visible {
    outline: none;
    background-size: 3px 100%;
    background-image: linear-gradient(var(--accent), var(--accent));
  }

  .centre {
    flex: 1;
    min-width: 0;
    container-type: inline-size;
  }
  header {
    position: sticky;
    top: 0;
    z-index: 1;
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    gap: 6px;
    box-sizing: border-box;
    height: var(--bar);
    padding: 0 14px;
    background: linear-gradient(var(--bg) 80%, transparent);
  }
  .tools,
  .corner {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .corner {
    justify-content: flex-end;
  }
  .wordy {
    width: auto;
    padding: 0 12px;
  }
  .wordy :global(svg) {
    display: none;
  }
  @container (max-width: 560px) {
    header {
      grid-template-columns: auto 1fr auto;
      gap: 4px;
      padding: 0 12px;
    }
    .tools,
    .corner {
      gap: 4px;
    }
    .wordy {
      width: var(--tile);
      padding: 0;
    }
    .wordy span {
      display: none;
    }
    .wordy :global(svg) {
      display: block;
    }
  }
  @container (max-width: 360px) {
    header {
      --tile: 36px;
      gap: 2px;
      padding: 0 6px;
    }
    .tools,
    .corner {
      gap: 2px;
    }
  }

  main {
    display: flex;
    flex-direction: column;
    box-sizing: border-box;
    max-width: 1400px;
    /* right of the conclusion for its verdict; left of it only what is to spare */
    --side: 240px;
    --left: clamp(56px, 100cqw - 1000px, 260px);
    margin: 0 auto;
    padding: 0 20px 40px;
  }
  .full {
    text-align: center;
  }
  /* premises grow upwards, so the conclusion stays in the middle */
  .premises {
    display: flex;
    flex-direction: column;
    justify-content: flex-end;
    min-height: calc(50dvh - var(--bar) - 36px);
  }
  .theory {
    align-self: center;
    font-size: 17px;
  }
  .theory.boxed {
    align-self: stretch;
    margin-bottom: 6px;
    padding: 4px 10px;
    border: 1px solid var(--line);
    border-radius: 14px;
  }
  .title {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 2px 10px;
    color: var(--dim);
  }
  .theory .add {
    margin: 4px 0;
    padding: 2px 12px;
  }
  .axiom {
    flex: 1;
    min-width: 0;
    font-size: 20px;
  }
  .name {
    width: 100%;
    padding: 0 6px;
    border-color: transparent;
    background: none;
    text-overflow: ellipsis;
  }
  .name:hover {
    border-color: var(--line);
  }
  .row {
    display: flex;
    align-items: baseline;
    gap: 10px;
    padding: 4px 0;
    border-top: 2px solid transparent;
  }
  .place {
    border-top-color: var(--ok);
  }
  .handle {
    flex: none;
    width: 46px;
    height: calc(var(--tile) + 6px);
    padding: 0;
    border-color: transparent;
    background: none;
    color: var(--dim);
    line-height: 1;
    cursor: grab;
    touch-action: none;
  }
  .formula {
    flex: 1;
    min-width: 0;
  }
  .actions {
    display: flex;
  }
  /* puts them on the line of the label */
  .actions::before {
    content: '\200b';
    width: 0;
    line-height: var(--tile);
  }
  @media (hover: hover) {
    .actions button {
      transition: opacity 0.12s;
    }
    .row:not(:hover, :focus-within) .actions button {
      opacity: 0;
    }
  }
  .premise {
    align-self: center;
    margin: 10px 0 16px;
  }
  .add {
    padding: 5px 18px;
    border-style: dashed;
    background: none;
    color: var(--dim);
  }
  .add.over {
    border-color: var(--ok);
    background: rgb(95 211 138 / 18%);
  }
  @media (pointer: coarse) {
    dl {
      display: none;
    }
  }

  .field {
    --tile: 48px;
    display: flex;
    align-items: center;
    gap: 8px;
    box-sizing: border-box;
    min-height: 72px;
    padding: 8px 14px 8px 22px;
    border: 1px solid var(--dim);
    border-radius: 36px;
    background: var(--face);
    font-size: 26px;
    transition:
      border-color 0.12s,
      box-shadow 0.12s;
  }
  .field:focus-within,
  .target {
    border-color: var(--accent);
    box-shadow: 0 0 0 1px var(--accent);
  }
  .field.valid {
    --result: var(--ok);
  }
  .field.invalid {
    --result: var(--bad);
  }
  .field.conflict {
    --result: var(--warn);
  }
  .field:is(.valid, .invalid, .conflict) {
    border-color: var(--result);
    box-shadow: 0 0 0 1px var(--result);
  }
  .field:is(.valid, .invalid, .conflict):is(.target, :focus-within) {
    box-shadow: 0 0 0 3px var(--result);
  }
  .field :global(.root) {
    border: none;
    outline: none;
    border-radius: 24px;
    background: none;
  }
  /* the whole field shows it */
  .field .formula > :global(.block:is(.selected, :focus-visible)) {
    outline: none;
  }
  .wipe {
    --tile: 40px;
    border-radius: 50%;
  }
  .therefore {
    color: var(--dim);
  }
  .problem {
    margin-top: 4px;
    color: var(--bad);
    font-size: 16px;
  }

  output {
    display: block;
  }
  .verdict {
    padding-top: 16px;
    text-align: center;
  }
  output strong {
    display: block;
    color: var(--dim);
    font-size: 26px;
    animation: appear 0.15s;
  }
  @keyframes appear {
    from {
      opacity: 0;
    }
  }
  .wait {
    animation: appear 0.6s infinite alternate;
  }
  output.valid strong {
    color: var(--ok);
  }
  output.conflict strong,
  .clash {
    color: var(--warn);
  }
  output.invalid strong {
    color: var(--bad);
  }
  .note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 6px 10px;
    margin-top: 10px;
    text-align: center;
  }
  /* the verdict stands beside the conclusion, which stays in the middle */
  @container (min-width: 640px) {
    .premises {
      padding-left: calc(var(--left) - 56px);
    }
    /* stays over the middle of the conclusion */
    .premise,
    .theory:not(.boxed) {
      align-self: flex-start;
      margin-left: calc(56px + (100% - 56px - var(--side)) / 2);
      translate: -50%;
    }
    .judged {
      display: grid;
      grid-template-columns: var(--left) minmax(0, 1fr) var(--side);
      align-items: start;
    }
    .field {
      grid-column: 2;
    }
    /* takes no height, so the buttons stay close to the field */
    .verdict {
      position: relative;
      z-index: 1;
      height: 0;
      margin-right: -20px;
      padding: 14px 0 0 12px;
      text-align: left;
    }
    .reasons {
      padding: 0 var(--side) 0 var(--left);
    }
    output strong {
      font-size: 22px;
    }
    output.conflict strong {
      font-size: 19px;
    }
    .note {
      justify-content: flex-start;
      gap: 6px;
      margin-top: 2px;
      font-size: 17px;
      text-align: left;
    }
  }
  .reasons {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: 6px;
    margin-top: 18px;
  }
  .reasons button {
    padding: 3px 10px;
    font-size: 17px;
    color: var(--dim);
    white-space: nowrap;
  }
  .reason {
    box-sizing: border-box;
    max-width: 100%;
    margin-top: 14px;
    padding: 14px;
    border: 1px solid var(--line);
    border-radius: 14px;
    overflow-x: auto;
  }

  .ghost {
    position: fixed;
    z-index: 2;
    max-width: 80vw;
    background: var(--bg);
    border-radius: 8px;
    opacity: 0.85;
    pointer-events: none;
    /* above the pointer, so the target stays visible */
    transform: translate(-50%, calc(-100% - 16px));
  }
  .ghost.out {
    outline: 2px solid var(--bad);
    opacity: 0.5;
  }

  /* no room for three columns: the menu opens over the page */
  @media (max-width: 1000px) {
    .menu {
      position: fixed;
      inset: var(--bar) auto auto 0;
      z-index: 2;
      height: auto;
      padding-bottom: 14px;
      border: 1px solid var(--line);
      border-left: none;
      background: var(--bg);
    }
    .menu + .edge {
      display: none;
    }
  }
  @media (max-width: 720px) {
    .app {
      flex-direction: column;
      min-height: 100dvh;
    }
    .edge,
    .copy {
      display: none;
    }
    .centre {
      flex: none;
      width: 100%;
    }
    main {
      padding: 0 12px 20px;
    }
    .premises {
      min-height: 14dvh;
    }
    .row {
      gap: 4px;
    }
    .handle {
      width: 28px;
    }
    .actions .icon {
      width: 32px;
    }
    .field {
      --tile: 44px;
      min-height: 64px;
      padding: 6px 10px 6px 16px;
      font-size: 22px;
    }
    .panel {
      --pad: 12px;
      width: 100%;
      max-width: none;
    }
    .menu {
      border-width: 1px 0;
    }
    /* in reach of the thumb */
    .blocks {
      top: auto;
      bottom: 0;
      gap: 6px;
      height: 42dvh;
      margin-top: auto;
      padding-top: 8px;
      border-top: 1px solid var(--line);
      background: var(--bg);
    }
  }
</style>
