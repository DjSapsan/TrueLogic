<script lang="ts">
  import type { ResultProps } from '../../contract'
  import { missing, sentences } from '../../library/say'

  const { request, names, axioms }: ResultProps = $props()
  const premises = $derived(request.premises.map((p) => p.formula))
  const lines = $derived(sentences(premises, request.conclusion, names, missing([...premises, request.conclusion], names)))
</script>

{#each lines as line, i (i)}
  {#if i && i === axioms.length}<hr />{/if}
  <p>{line}</p>
{/each}

<style>
  p {
    margin: 0;
    overflow-wrap: anywhere;
  }
  hr {
    margin: 10px 0;
    border: none;
    border-top: 1px solid var(--line);
  }
</style>
