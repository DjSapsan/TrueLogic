<script lang="ts">
  import type { ResultProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'

  const { response, label }: ResultProps = $props()

  const set = (tuples: string[][]) =>
    tuples.length ? `{${tuples.map((things) => (things.length > 1 ? `(${things.join(', ')})` : things)).join(', ')}}` : '∅'
  const values = $derived.by(() => {
    const { countermodel = {}, structure } = response
    return [
      ...(structure
        ? [
            t('model.domain', { set: set(structure.domain.map((thing) => [thing])) }),
            ...Object.entries(structure.constants).map(([name, thing]) => `${label('const', name)}=${thing}`),
            ...Object.entries(structure.predicates).map(([name, tuples]) => `${label('pred', name)}=${set(tuples)}`),
            ...Object.entries(structure.middle?.predicates ?? {}).flatMap(([name, tuples]) =>
              tuples.length ? t(`model.${structure.middle!.value}`, { name: label('pred', name), set: set(tuples) }) : [],
            ),
          ]
        : []),
      ...Object.entries(countermodel).map(([name, value]) => `${label('atom', name)}=${t(`${value}`)}`),
    ]
  })
</script>

<ul>
  {#each values as value, i (i)}<li>{value}</li>{/each}
</ul>

<style>
  ul {
    width: fit-content;
    max-width: 100%;
    margin: 0 auto;
    padding: 0;
    list-style: none;
    overflow-wrap: anywhere;
  }
</style>
