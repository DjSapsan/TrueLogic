import type { Drag, Editor, Over } from './editor.svelte'
import { get, host, isTerm, type Draft, type Path } from './model'

/** Follows the pointer once it moves; a still press stays a click. Escape or a lost touch ends with null. */
function track(down: PointerEvent, onmove: (x: number, y: number) => void, onend: (up: PointerEvent | null) => void) {
  if (down.button !== 0 || !down.isPrimary) return
  const listening = new AbortController()
  const { signal } = listening
  let moving = false
  const end = (up: PointerEvent | null) => {
    listening.abort()
    if (!moving) return
    // releasing over the starting element would also count as a click on it
    const swallowing = new AbortController()
    addEventListener('click', (e) => e.stopPropagation(), { capture: true, signal: swallowing.signal })
    setTimeout(() => swallowing.abort())
    onend(up)
  }
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerId !== down.pointerId) return
      moving ||= Math.hypot(e.clientX - down.clientX, e.clientY - down.clientY) > 4
      if (moving) onmove(e.clientX, e.clientY)
    },
    { signal },
  )
  addEventListener('pointerup', (e) => e.pointerId === down.pointerId && end(e), { signal })
  addEventListener('pointercancel', (e) => e.pointerId === down.pointerId && end(null), { signal })
  addEventListener('keydown', (e) => e.key === 'Escape' && end(null), { signal })
}

function drag(
  down: PointerEvent,
  editor: Editor,
  what: Pick<Drag, 'block' | 'from'>,
  over: (x: number, y: number) => Over,
  drop: (drag: Drag) => void,
) {
  track(
    down,
    (x, y) => {
      if (!editor.drag) editor.commit()
      editor.drag = { ...what, x, y, over: over(x, y) }
    },
    (up) => {
      const last = editor.drag
      editor.drag = null
      if (!up || !last) return
      drop(last)
      if (up.pointerType !== 'touch') editor.focus()
    },
  )
}

/** The pointer itself, then a little around it, so that small slots are easy to hit. */
const REACH = [[0, 0], [0, -14], [0, 14], [-14, 0], [14, 0]] as const

function under(x: number, y: number, removable: boolean, { doc }: Editor, block: Draft): Over {
  for (const [dx, dy] of REACH) {
    const el = document.elementFromPoint(x + dx, y + dy)?.closest<HTMLElement>('[data-path], [data-new], [data-axiom]')
    if (!el) continue
    if (el.dataset.path === undefined) {
      if (isTerm(block)) continue
      return el.dataset.axiom === undefined ? 'new' : 'axiom'
    }
    const path = host(doc, el.dataset.path, block)
    if (path === undefined) continue
    const box = document.querySelector(`[data-path="${path}"]`)!.getBoundingClientRect()
    return { path, side: x < box.left + box.width / 2 ? 1 : 0 }
  }
  return removable && !document.elementFromPoint(x, y)?.closest('[data-row]') ? 'out' : null
}

/** Reports how far the pointer has travelled sideways. */
export function dragEdge(down: PointerEvent, onmove: (dx: number) => void) {
  track(
    down,
    (x) => onmove(x - down.clientX),
    () => {},
  )
}

export function dragBlock(down: PointerEvent, editor: Editor, block: Draft, from?: Path) {
  drag(
    down,
    editor,
    { block, from },
    (x, y) => under(x, y, !!from, editor, block),
    (d) => editor.drop(d),
  )
}

export function dragRow(down: PointerEvent, editor: Editor, id: string) {
  const { axiom = false } = editor.doc.find((r) => r.id === id)!
  // folded axioms are not on the page
  const above = (y: number) =>
    (editor.open ? 0 : editor.axioms.length) +
    [...document.querySelectorAll('[data-premise]')].filter((el) => {
      const box = el.getBoundingClientRect()
      return box.top + box.height / 2 < y
    }).length
  drag(
    down,
    editor,
    { block: get(editor.doc, id)! },
    (_, y) => ({ row: editor.placeFor(id, above(y)), axiom }),
    (d) => {
      if (d.over && typeof d.over === 'object' && 'row' in d.over) editor.moveRow(id, d.over.row)
    },
  )
}
