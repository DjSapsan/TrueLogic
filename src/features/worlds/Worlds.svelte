<script lang="ts">
  import type { ResultProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'
  import { arrange, arrows, curve } from './layout'

  const { response, label }: ResultProps = $props()
  const id = $props.id()

  const LINE = 22
  const LONGEST = 24
  const worlds = $derived(response.worlds!)
  const facts = $derived(worlds.facts.map((atoms) => atoms.map((name) => label('atom', name))))
  const short = (text: string) => (text.length > LONGEST ? `${text.slice(0, LONGEST - 1)}…` : text)
  const shown = $derived(facts.map((atoms) => atoms.map(short)))
  const list = $derived(arrows(worlds))
  const layout = $derived(
    arrange(
      shown.map((atoms, i) => ({
        width: Math.max(58, ...[...atoms, worlds.names[i]!].map((text) => text.length * 10 + 24)),
        height: LINE * Math.max(2, atoms.length + 1) + 10,
      })),
      list,
    ),
  )
  const paths = $derived(
    list.map(([a, b]) => {
      const [from, to] = [layout.boxes[a!]!, layout.boxes[b!]!]
      const back = list.some(([c, d]) => c === b && d === a)
      const straight = !back && layout.rows[b!]! - layout.rows[a!]! === 1
      return curve(from, to, straight ? 0 : 26)
    }),
  )
  const spoken = $derived(
    worlds.names
      .map((name, i) => {
        const seen = worlds.access.flatMap(([a, b]) => (a === i ? worlds.names[b!]! : []))
        return t('worlds.text', { w: name, facts: facts[i]!.join(', ') || '∅', seen: seen.join(', ') || '∅' })
      })
      .join(' '),
  )
</script>

<svg viewBox="0 0 {layout.width} {layout.height}" width={layout.width} role="img" aria-label={spoken}>
  <defs>
    <marker id="{id}-tip" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" class="tip" />
    </marker>
  </defs>
  {#each paths as d, i (i)}<path {d} class="arrow" marker-end="url(#{id}-tip)" />{/each}
  {#each layout.boxes as { x, y, width, height }, i (i)}
    <g data-world={worlds.names[i]}>
      <rect x={x - width / 2} y={y - height / 2} {width} {height} rx="12" class={[!i && 'first']} />
      <text {x} y={y - height / 2 + LINE * 0.5 + 5} class="name">{worlds.names[i]}</text>
      {#each shown[i] as atom, j (j)}
        <text {x} y={y - height / 2 + LINE * (j + 1.5) + 5}><title>{facts[i]![j]}</title>{atom}</text>
      {/each}
    </g>
  {/each}
</svg>
<p>{t('worlds.caption', { w: worlds.names[0]! })} {worlds.frame === 'k' ? '' : t(`worlds.${worlds.frame}`)}</p>

<style>
  svg {
    display: block;
    max-width: 100%;
    height: auto;
    margin: 0 auto;
  }
  rect {
    fill: var(--raised);
    stroke: var(--line);
    stroke-width: 1.5;
  }
  .first {
    stroke: var(--bad);
  }
  .arrow {
    fill: none;
    stroke: var(--dim);
    stroke-width: 1.5;
  }
  .tip {
    fill: var(--dim);
  }
  text {
    fill: var(--fg);
    font-size: 17px;
    text-anchor: middle;
    dominant-baseline: central;
  }
  .name {
    fill: var(--dim);
    font-size: 15px;
  }
  p {
    margin: 10px 0 0;
    color: var(--dim);
    font-size: 16px;
    text-align: center;
  }
</style>
