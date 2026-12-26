<script lang="ts">
  import type { AxiomProps } from '../../contract'
  import { missing, sentences } from '../../library/say'

  const { formula, names }: AxiomProps = $props()
</script>

{#if !missing([formula], names).length}<p>{sentences([], formula, names, [])[0]}</p>{/if}

<style>
  p {
    padding: 2px 6px 6px;
    color: var(--dim);
    font-size: 17px;
    overflow-wrap: anywhere;
  }
</style>
