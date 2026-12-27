import type { Request } from '.'
import json from './schema.json'

/** The JSON Schema keywords the contract uses. `oneOf` variants are told apart by their `op`. */
export interface Schema {
  $ref?: string
  $defs?: Record<string, Schema>
  oneOf?: Schema[]
  enum?: unknown[]
  type?: string
  pattern?: string
  maxLength?: number
  minItems?: number
  maxItems?: number
  items?: Schema
  prefixItems?: Schema[]
  required?: string[]
  properties?: Record<string, Schema | undefined>
  additionalProperties?: boolean | Schema
}

export const schema: Schema & { $defs: Record<string, Schema> } = json

const typeOf = (v: unknown) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v)

/** Uses a work list instead of recursion, so hostile nesting cannot overflow the stack. */
export function matches(root: Schema, value: unknown, defs = root.$defs ?? {}): boolean {
  const todo: [Schema | undefined, unknown][] = [[root, value]]
  for (let next; (next = todo.pop()); ) {
    const [s, v] = next
    if (!s) return false
    if (s.$ref) {
      todo.push([defs[s.$ref.replace('#/$defs/', '')], v])
      continue
    }
    if (s.oneOf) {
      const op = (v as { op?: unknown } | null | undefined)?.op
      todo.push([s.oneOf.find((o) => o.properties?.op?.enum?.includes(op)), v])
      continue
    }
    if (s.enum && !s.enum.includes(v)) return false
    if (s.type && s.type !== typeOf(v)) return false
    if (v === Infinity || v === -Infinity) return false // 1e999 in JSON
    if (typeof v === 'string') {
      if (v.length > (s.maxLength ?? Infinity)) return false
      if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) return false
    } else if (Array.isArray(v)) {
      if (v.length < (s.minItems ?? 0) || v.length > (s.maxItems ?? Infinity)) return false
      if (s.items) for (const item of v) todo.push([s.items, item])
      s.prefixItems?.forEach((rule, i) => i < v.length && todo.push([rule, v[i]]))
    } else if (typeOf(v) === 'object') {
      const o = v as Record<string, unknown>
      if (s.required?.some((k) => !Object.hasOwn(o, k))) return false
      for (const k of Object.keys(o)) {
        const rule = Object.hasOwn(s.properties ?? {}, k) ? s.properties![k] : (s.additionalProperties ?? true)
        if (rule === false) return false
        if (rule !== true) todo.push([rule, o[k]])
      }
    }
  }
  return true
}

export const isRequest = (v: unknown): v is Request => matches(schema.$defs.request!, v, schema.$defs)
