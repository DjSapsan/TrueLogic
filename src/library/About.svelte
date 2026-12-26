<script lang="ts">
  /** A heading that opens its explanation. */
  const { title, text, note = '' }: { title: string; text: string; note?: string } = $props()
</script>

<details>
  <summary>{title} <span>?</span>{#if note}<small class="warn">{note}</small>{/if}</summary>
  <p>{text}</p>
</details>

<style>
  details {
    margin-bottom: 8px;
  }
  summary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    font-size: 18px;
    list-style: none;
  }
  span {
    display: grid;
    place-items: center;
    width: 24px;
    height: 24px;
    border: 1px solid var(--line);
    border-radius: 50%;
    background: var(--face);
    color: var(--dim);
    font-size: 15px;
  }
  small {
    margin-left: auto;
  }
  p {
    margin-top: 6px;
    color: var(--dim);
    font-size: 16px;
  }
</style>
