import { expect, test } from 'vitest'
import { arrange, draw } from './layout'

/** Whether an arrow runs behind a box that it neither leaves nor enters. */
function hidden(list: number[][], count: number) {
  const { boxes, rows } = arrange(Array.from({ length: count }, () => ({ width: 58, height: 54 })), list)
  const { paths, left, right } = draw(boxes, rows, list)
  return paths.some((d, n) => {
    const [x0, y0, x1, y1, x2, y2] = d.match(/-?[\d.]+/g)!.map(Number) as [number, number, number, number, number, number]
    return Array.from({ length: 101 }, (_, i) => i / 100).some((t) => {
      const [x, y] = [[x0, x1, x2], [y0, y1, y2]].map(([a, b, c]) => (1 - t) ** 2 * a! + 2 * t * (1 - t) * b! + t * t * c!) as [number, number]
      return x < left - 1 || x > right + 1 || boxes.some((b, i) => !list[n]!.includes(i) && Math.abs(x - b.x) < b.width / 2 && Math.abs(y - b.y) < b.height / 2)
    })
  })
}

test.each<[string, number, number[][]]>([
  ['back over a row', 3, [[0, 1], [1, 2], [2, 0]]],
  ['back over two rows', 4, [[0, 1], [1, 2], [2, 3], [3, 0], [3, 1]]],
  ['past a world of the same row', 4, [[0, 1], [0, 2], [0, 3], [1, 3]]],
  ['there and back past a world', 4, [[0, 1], [0, 2], [0, 3], [1, 3], [3, 1]]],
])('no arrow runs behind another world: %s', (_, count, list) => expect(hidden(list, count)).toBe(false))
