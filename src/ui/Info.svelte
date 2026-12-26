<script lang="ts">
  import { t } from '../i18n/index.svelte'

  /** A small (?) that opens the details below, in a wrapping flex row. */
  const { text }: { text: string } = $props()
  let open = $state(false)
</script>

<button title={text} aria-label={t('details')} aria-expanded={open} onclick={() => (open = !open)}>?</button>
{#if open}<p>{text}</p>{/if}

<style>
  button {
    flex: none;
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 50%;
    color: var(--dim);
    font-size: 15px;
    line-height: 1;
  }
  p {
    flex-basis: 100%;
    color: var(--dim);
    font-size: 16px;
  }
</style>
