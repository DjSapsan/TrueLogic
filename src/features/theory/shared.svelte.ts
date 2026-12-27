import type { PanelProps } from '../../contract'
import { library, theory, type Saved } from './library'

/** The saved theories, as all parts of the feature see them. */
class Shared {
  items = $state.raw(library.read())

  find = (name: string) => this.items.find((i) => name && i.name === name)

  /** False if it cannot be stored. */
  change(how: (items: Saved[]) => Saved[]) {
    const next = library.update(how)
    if (next) this.items = next
    return !!next
  }

  /** The axioms as they are now, under a name; null while there are none or one is unfinished. */
  make(name: string, { theory: { name: old, axioms }, logic, names }: PanelProps): Saved | null {
    return axioms?.length ? theory(name, logic, axioms, names, this.find(old)?.theorems) : null
  }
}
export const shared = new Shared()
