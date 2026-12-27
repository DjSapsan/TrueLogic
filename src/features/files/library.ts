import { createLibrary, type Item as Named } from '../../library'

export interface Item extends Named {
  /** As the editor gave it; the editor checks it again on loading. */
  argument: unknown
}

export const { pack, unpack, read, damaged, put, merge, update } = createLibrary<Item>('truelogic.library', { argument: { type: 'object' } })

/** JSON as ASCII, so that base64 needs no byte conversion. */
export const encode = (json: string) =>
  btoa(json.replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`))

export function decode(code: string): string | null {
  try {
    return atob(code.replace(/\s/g, '').replaceAll('-', '+').replaceAll('_', '/'))
  } catch {
    return null
  }
}
