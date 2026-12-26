<script lang="ts">
  import type { ResultProps } from '../../contract'
  import { t } from '../../i18n/index.svelte'

  const { response, label: called }: ResultProps = $props()
  const id = $props.id()

  type Point = [x: number, y: number]
  const OUTSIDE: Point = [268, 236]
  /** For one, two and three predicates; `middles` by region. */
  const LAYOUTS: { r: number; circles: Point[]; labels: Point[]; middles: Point[] }[] = [
    { r: 80, circles: [[150, 125]], labels: [[12, 30]], middles: [OUTSIDE, [150, 125]] },
    {
      r: 75,
      circles: [[108, 125], [192, 125]],
      labels: [[12, 30], [288, 30]],
      middles: [OUTSIDE, [72, 125], [228, 125], [150, 125]],
    },
    {
      r: 70,
      circles: [[112, 95], [188, 95], [150, 161]],
      labels: [[12, 24], [288, 24], [12, 236]],
      middles: [OUTSIDE, [80, 80], [220, 80], [150, 66], [150, 203], [102, 137], [198, 137], [150, 115]],
    },
  ]

  const venn = $derived(response.venn!)
  const layout = $derived(LAYOUTS[venn.predicates.length - 1]!)
  const marks = $derived.by(() => {
    const free = 2 ** venn.predicates.length - venn.empty.length
    const names = Object.entries(venn.constants).map(([name, regions]) => ({ label: called('const', name), regions }))
    const all = [
      // a name already shows that something is there
      ...venn.some
        .filter((set) => !names.some((n) => n.regions.every((r) => set.includes(r))))
        .map((regions) => ({ label: '×', regions })),
      ...names.filter((n) => n.regions.length === 1 || n.regions.length < free),
    ]
    const inRegion = (r: number) => all.filter((m) => m.regions.includes(r))
    return all.map((mark) => ({
      label: mark.label,
      points: mark.regions.map((r): Point => {
        const row = inRegion(r)
        const [x, y] = layout.middles[r]!
        return [x + (row.indexOf(mark) - (row.length - 1) / 2) * 16, y]
      }),
    }))
  })
</script>

{#snippet shade(region: number, i: number)}
  {#if i === venn.predicates.length}
    <rect width="300" height="260" fill="url(#{id}-lines)" />
  {:else}
    <g mask="url(#{id}-{(region >> i) & 1 ? 'in' : 'out'}-{i})">{@render shade(region, i + 1)}</g>
  {/if}
{/snippet}

<svg viewBox="0 0 300 260" role="img" aria-label={t('view.venn')}>
  <defs>
    <pattern id="{id}-lines" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
      <line y2="6" class="hatch" />
    </pattern>
    {#each layout.circles as [cx, cy], i (i)}
      <mask id="{id}-in-{i}"><circle {cx} {cy} r={layout.r} fill="white" /></mask>
      <mask id="{id}-out-{i}">
        <rect width="300" height="260" fill="white" />
        <circle {cx} {cy} r={layout.r} fill="black" />
      </mask>
    {/each}
  </defs>
  {#each venn.empty as region (region)}<g data-empty={region}>{@render shade(region, 0)}</g>{/each}
  <rect x="1" y="1" width="298" height="258" rx="12" class="edge" />
  {#each layout.circles as [cx, cy], i (i)}
    <circle {cx} {cy} r={layout.r} class="edge" />
    <text x={layout.labels[i]![0]} y={layout.labels[i]![1]} class={['label', i === 1 && 'right']}>{called('pred', venn.predicates[i]!)}</text>
  {/each}
  {#each marks as { label, points }, i (i)}
    <polyline points={points.join(' ')} class="join" />
    {#each points as [x, y], j (j)}<text {x} {y} class="mark">{label}</text>{/each}
  {/each}
</svg>
<p>{t('venn.caption')}</p>

<style>
  svg {
    display: block;
    width: min(100%, 420px);
    margin: 0 auto;
  }
  .edge {
    fill: none;
    stroke: var(--dim);
    stroke-width: 1.5;
  }
  .hatch {
    stroke: var(--dim);
    stroke-width: 2.5;
  }
  .join {
    fill: none;
    stroke: var(--ok);
    stroke-dasharray: 3 3;
  }
  text {
    fill: var(--fg);
    font-size: 17px;
    text-anchor: middle;
    dominant-baseline: central;
  }
  .label {
    fill: var(--accent);
    text-anchor: start;
  }
  .right {
    text-anchor: end;
  }
  .mark {
    fill: var(--ok);
    stroke: var(--bg);
    stroke-width: 5px;
    paint-order: stroke;
  }
  p {
    margin: 10px 0 0;
    color: var(--dim);
    font-size: 16px;
    text-align: center;
  }
</style>
