import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Request, Response } from '../contract'
import { createSolver } from './client'

class FakeWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null
  onerror: (() => void) | null = null
  postMessage = vi.fn()
  terminate = vi.fn()
}

const request = (id: string): Request => ({ v: 1, id, logic: 'any', premises: [], conclusion: { op: 'top' } })
const response = (id: string): Response => ({ v: 1, id, status: 'valid', warnings: [] })

let workers: FakeWorker[]
const start = (ms?: number) =>
  createSolver(() => {
    workers.push(new FakeWorker())
    return workers.at(-1) as unknown as Worker
  }, ms)

beforeEach(() => {
  workers = []
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

test('spawns one worker lazily and reuses it', async () => {
  const solve = start()
  expect(workers).toHaveLength(0)
  for (const id of ['1', '2']) {
    const result = solve(request(id))
    expect(workers[0]!.postMessage).toHaveBeenLastCalledWith(request(id))
    workers[0]!.onmessage!({ data: response(id) })
    expect(await result).toEqual(response(id))
  }
  expect(workers).toHaveLength(1)
  expect(vi.getTimerCount()).toBe(0)
})

test('ignores answers to other requests', async () => {
  const result = start()(request('2'))
  workers[0]!.onmessage!({ data: { ...response('1'), status: 'invalid' } })
  workers[0]!.onmessage!({ data: response('2') })
  expect(await result).toEqual(response('2'))
})

test('a newer request replaces a running one', async () => {
  const solve = start(100)
  const settled = vi.fn()
  solve(request('1')).then(settled, settled)
  const result = solve(request('2'))
  expect(workers).toHaveLength(2)
  expect(workers[0]!.terminate).toHaveBeenCalledOnce()
  expect(workers[0]!.onmessage).toBeNull()
  expect(vi.getTimerCount()).toBe(1)
  workers[1]!.onmessage!({ data: response('2') })
  expect(await result).toEqual(response('2'))
  await vi.advanceTimersByTimeAsync(1000)
  expect(settled).not.toHaveBeenCalled()
})

test('gives up on a silent worker', async () => {
  const solve = start(100)
  const result = solve(request('1'))
  await vi.advanceTimersByTimeAsync(99)
  expect(workers[0]!.terminate).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(await result).toEqual({ v: 1, id: '1', status: 'unknown', warnings: ['limit-time'] })
  expect(workers[0]!.terminate).toHaveBeenCalledOnce()
  solve(request('2'))
  expect(workers).toHaveLength(2)
})

test('reports a crashed worker and replaces it', async () => {
  const solve = start()
  const result = solve(request('1'))
  workers[0]!.onerror!()
  expect(await result).toEqual({ v: 1, id: '1', status: 'error', warnings: [], error: 'internal' })
  expect(vi.getTimerCount()).toBe(0)
  solve(request('2'))
  expect(workers).toHaveLength(2)
})
