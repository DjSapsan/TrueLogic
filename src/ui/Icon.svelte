<script module lang="ts">
  const SHAPES = {
    menu: 'M4 7h16M4 12h16M4 17h16',
    panel: 'M6 5h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2M14.5 5v14',
    undo: 'M8 13 4 9l4-4M4 9h10a5 5 0 0 1 0 10h-3',
    redo: 'M16 13l4-4-4-4M20 9H10a5 5 0 0 0 0 10h3',
    clear: 'M5 7h14M10 7V4.5h4V7M7 7l.8 12h8.4L17 7',
    names: 'M4 5v6.5l8.5 8.5 7-7L11 4.5H4.5zM8.2 8.7h.01',
    copy: 'M9 9h10v10H9zM15 9V5H5v10h4',
    edit: 'M5 19l1-4L16 5l3 3L9 18zM13.5 7.5l3 3',
    close: 'M7 7l10 10M17 7 7 17',
  }
</script>

<script lang="ts">
  const { name }: { name: keyof typeof SHAPES } = $props()
</script>

<svg viewBox="0 0 24 24" aria-hidden="true"><path d={SHAPES[name]} /></svg>
