import { isRequest, type ErrorCode, type Response } from '../contract'
import { solve } from './solve'

function answer(data: unknown): Response {
  const id = (data as { id?: unknown } | null)?.id
  const fail = (error: ErrorCode): Response => ({
    v: 1,
    id: typeof id === 'string' ? id : '',
    status: 'error',
    warnings: [],
    error,
  })
  try {
    return isRequest(data) ? solve(data) : fail('bad-request')
  } catch {
    return fail('internal')
  }
}

addEventListener('message', ({ data }) => postMessage(answer(data)))
