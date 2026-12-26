import type { Formula, Label, Names, Term } from '../../contract'
import type { Key } from '../../i18n/index.svelte'
import { theory, type Saved } from './library'

const [x, y, z, v] = ['x', 'y', 'z', 'v'].map((name): Term => ({ op: 'var', name })) as [Term, Term, Term, Term]
const is = (name: string, ...args: Term[]): Formula => ({ op: 'pred', name, args })
const not = (f: Formula): Formula => ({ op: 'not', args: [f] })
const imp = (a: Formula, b: Formula): Formula => ({ op: 'imp', args: [a, b] })
const and = (...all: Formula[]) => all.reduce((a, b): Formula => ({ op: 'and', args: [a, b] }))
const same = (a: Term, b: Term): Formula => ({ op: 'eq', args: [a, b] })
const quantify = (op: 'forall' | 'exists', variables: Term[], body: Formula) =>
  variables.reduceRight((f, variable): Formula => ({ op, args: [variable, f] }), body)
const all = (variables: Term[], body: Formula) => quantify('forall', variables, body)
const some = (variables: Term[], body: Formula) => quantify('exists', variables, body)

const axiom = (en: string, uk: string, formula: Formula): { formula: Formula; label: Label } => ({ formula, label: { en, uk } })
const irreflexive = (p: string) => axiom('Irreflexivity', 'Іррефлексивність', all([x], not(is(p, x, x))))
const transitive = (p: string) => axiom('Transitivity', 'Транзитивність', all([x, y, z], imp(and(is(p, x, y), is(p, y, z)), is(p, x, z))))

const ready = (title: Key, names: Names['pred'], ...axioms: ReturnType<typeof axiom>[]): { title: Key; theory: Saved } => ({
  title,
  theory: theory('', 'classical-first-order', axioms, { pred: names }),
})

/** Theories to start from. */
export const readyMade = [
  ready(
    'theory.order',
    { O: { en: { name: 'Older', is: 'is older than' }, uk: { name: 'Старше', is: 'старше за' } } },
    irreflexive('O'),
    transitive('O'),
  ),
  ready(
    'theory.equivalence',
    { S: { en: { name: 'SameAge', is: 'is the same age as' }, uk: { name: 'Ровесник', is: 'є ровесником' } } },
    axiom('Reflexivity', 'Рефлексивність', all([x], is('S', x, x))),
    axiom('Symmetry', 'Симетричність', all([x, y], imp(is('S', x, y), is('S', y, x)))),
    transitive('S'),
  ),
  ready(
    'theory.family',
    {
      A: { en: { name: 'Ancestor', is: 'is an ancestor of' }, uk: { name: 'Предок', is: 'є предком' } },
      P: { en: { name: 'Parent', is: 'is a parent of' }, uk: { name: 'Батьки', is: 'є батьком чи матір’ю' } },
    },
    axiom('Parents are ancestors', 'Батьки є предками', all([x, y], imp(is('P', x, y), is('A', x, y)))),
    transitive('A'),
    axiom('No one is their own ancestor', 'Ніхто не є власним предком', all([x], not(is('A', x, x)))),
  ),
  ready(
    'theory.geometry',
    {
      I: { en: { name: 'On', is: 'lies on' }, uk: { name: 'На', is: 'лежить на' } },
      L: {
        en: { name: 'Line', is: 'is a line', plural: 'lines', are: 'are lines' },
        uk: { name: 'Пряма', is: 'є прямою', plural: 'прямі', are: 'є прямими' },
      },
      P: {
        en: { name: 'Point', is: 'is a point', plural: 'points', are: 'are points' },
        uk: { name: 'Точка', is: 'є точкою', plural: 'точки', are: 'є точками' },
      },
    },
    axiom(
      'A line through two points',
      'Пряма через дві точки',
      all([x, y], imp(and(is('P', x), is('P', y), not(same(x, y))), some([z], and(is('L', z), is('I', x, z), is('I', y, z))))),
    ),
    axiom(
      'Only one such line',
      'Така пряма лише одна',
      all(
        [x, y, z, v],
        imp(
          and(is('P', x), is('P', y), not(same(x, y)), is('L', z), is('L', v), is('I', x, z), is('I', y, z), is('I', x, v), is('I', y, v)),
          same(z, v),
        ),
      ),
    ),
    axiom(
      'Two points on every line',
      'Дві точки на кожній прямій',
      all([z], imp(is('L', z), some([x, y], and(is('P', x), is('P', y), not(same(x, y)), is('I', x, z), is('I', y, z))))),
    ),
  ),
]
