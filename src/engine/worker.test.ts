import { afterAll, expect, test, vi } from 'vitest'

afterAll(() => {
  vi.unstubAllGlobals()
})

test('answers valid requests and rejects anything else', async () => {
  const listen = vi.fn()
  const post = vi.fn()
  vi.stubGlobal('addEventListener', listen)
  vi.stubGlobal('postMessage', post)
  await import('./worker')
  const send = (data: unknown) => {
    listen.mock.lastCall![1]({ data })
    return post.mock.lastCall![0]
  }

  const request = { v: 1, id: '7', logic: 'classical-propositional', premises: [], conclusion: { op: 'top' } }
  expect(send(request)).toMatchObject({ v: 1, id: '7', status: 'valid', warnings: [] })
  expect(send({ ...request, conclusion: null })).toMatchObject({ id: '7', status: 'error', error: 'bad-request' })
  for (const data of [null, 'p', { ...request, id: 7 }])
    expect(send(data)).toMatchObject({ id: '', status: 'error', error: 'bad-request' })
})
