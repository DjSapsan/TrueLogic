<script lang="ts">
  import type { PanelProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import Shelf from '../../library/Shelf.svelte'
  import { library } from './library'
  import { readyMade } from './ready'
  import { shared } from './shared.svelte'

  const props: PanelProps = $props()
</script>

<Shelf
  {library}
  bind:items={shared.items}
  starters={readyMade.map(({ title, theory }) => ({ ...theory, name: t(title) }))}
  current={props.theory.name}
  make={(name) => shared.make(name, props)}
  open={props.adopt}
  saved={props.nameTheory}
  label={t('theory')}
  info={t('theory.info')}
  file="truelogic-theories.json"
/>
