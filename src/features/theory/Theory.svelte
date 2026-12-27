<script lang="ts">
  import type { PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import Shelf from '../../library/Shelf.svelte'
  import { library } from './library'
  import { readyMade } from './ready'
  import { shared } from './shared.svelte'

  const props: PanelProps = $props()

  const argument = $derived(JSON.stringify([props.logic, props.premises, props.conclusion]))
  /** The argument that a theory could not be opened in. */
  let refused = $state('')
</script>

<Shelf
  {library}
  bind:items={shared.items}
  starters={readyMade.map(({ title, theory }) => ({ ...theory, name: t(title) }))}
  current={props.theory.name}
  make={(name) => shared.make(name, props)}
  open={(theory) => {
    refused = props.adopt(theory) ? '' : argument
  }}
  saved={props.nameTheory}
  label={t('theory')}
  info={t('theory.info')}
  file="truelogic-theories.json"
/>
{#if refused === argument}<p role="alert">{t('theory.refused')}</p>{/if}
