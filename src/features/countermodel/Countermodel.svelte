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
    ].join(', ')
  })
</script>

<p>{values}</p>

<style>
  p {
    text-align: center;
    overflow-wrap: anywhere;
  }
</style>
