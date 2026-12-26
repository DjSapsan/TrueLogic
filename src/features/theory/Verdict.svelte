<script lang="ts">
  import { tick } from 'svelte'
  import type { Formula, PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import { NAME } from '../../library'
  import { library, needed, type Theorem } from './library'
  import { shared } from './shared.svelte'

  const props: PanelProps = $props()
  const key = (f: Formula) => JSON.stringify(f)

  /** Ids of what the conclusion was found to need, premises first; null without a theory or a proof. */
  const used = $derived.by(() => {
    const { answered, theory } = props
    const ids = answered && theory.axioms?.length ? needed(answered.request, answered.response) : null
    const axiom = (id: string) => theory.axioms!.some((a) => a.id === id)
    return ids && { premises: ids.filter((id) => !axiom(id)), axioms: ids.filter(axiom) }
  })
  /** The current conclusion, if it follows from the axioms alone. */
  const theorem = $derived.by((): Theorem | null => {
    if (!props.answered || !used || used.premises.length) return null
    const { premises, conclusion } = props.answered.request
    return { formula: conclusion, used: premises.filter((p) => used.axioms.includes(p.id)).map((p) => p.formula) }
  })
  const kept = $derived(!!theorem && shared.find(props.theory.name)?.theorems.some((o) => key(o.formula) === key(theorem.formula)))

  /** The theorem that waits for the theory to be named. */
  let naming = $state('')
  let name = $state('')
  let failed = $state(false)
  let field = $state<HTMLInputElement>()
  const wanted = $derived(name.trim())

  async function start() {
    if (props.theory.name) return keep(props.theory.name)
    naming = key(theorem!.formula)
    name = ''
    await tick()
    field?.focus()
  }

  function keep(as: string) {
    const added = theorem!
    // a new name takes the axioms along; under the old one they are saved only by hand
    const theory = as === props.theory.name && shared.find(as) ? null : shared.make(as, props)
    failed = !shared.change((all) =>
      (theory ? library.put(all, theory) : all).map((i) =>
        i.name === as ? { ...i, theorems: [...i.theorems.filter((o) => key(o.formula) !== key(added.formula)), added] } : i,
      ),
    )
    if (failed) return
    naming = ''
    if (as !== props.theory.name) props.nameTheory(as)
  }
</script>

{#if used}
  <div class="used">
    {#if used.premises.length || used.axioms.length}
      <small>{t('theorem.uses', { list: [...used.premises, ...used.axioms].map((id) => props.rows[id]).join(', ') })}</small>
    {/if}
    {#if kept}
      <small>★ {t('theorem.kept')}</small>
    {:else if theorem && naming === key(theorem.formula)}
      <form
        onsubmit={(e) => {
          e.preventDefault()
          if (wanted) keep(wanted)
        }}
      >
        <input
          bind:this={field}
          bind:value={name}
          maxlength={NAME}
          aria-label={t('theorem.theory')}
          placeholder={t('theorem.theory')}
          onkeydown={(e) => {
            if (e.key === 'Escape') naming = ''
          }}
        />
        <button disabled={!wanted}>{t(shared.find(wanted) ? 'shelf.replace' : 'shelf.save')}</button>
      </form>
    {:else if theorem}
      <button class="quiet" onclick={start}>☆ {t('theorem.save')}</button>
    {/if}
    {#if failed}<p role="alert">{t('shelf.full')}</p>{/if}
  </div>
{/if}

<style>
  .used {
    margin-top: 2px;
    font-size: 17px;
  }
  small {
    display: block;
    overflow-wrap: anywhere;
  }
  .quiet {
    padding: 2px 0;
    color: var(--dim);
  }
  form {
    display: flex;
    gap: 6px;
    max-width: 320px;
    margin: 0 auto;
  }
  input {
    flex: 1;
    width: 0;
  }
</style>
