import { LIMITS, type Response, type Solve } from '../contract'

/** Runs one request at a time: a new one replaces a running one, whose promise then never settles. */
export function createSolver(spawn: () => Worker, ms = LIMITS.ms * 2): Solve {
  let worker: Worker | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  const settle = () => {
    clearTimeout(timer)
    timer = undefined
  }
  const stop = () => {
    settle()
    if (worker) worker.onmessage = worker.onerror = null
    worker?.terminate()
    worker = undefined
  }

  return (request) => {
    if (timer !== undefined) stop()
    const w = (worker ??= spawn())
    return new Promise((resolve) => {
      const fail = (rest: Pick<Response, 'status' | 'warnings' | 'error'>) => {
        stop()
        resolve({ v: 1, id: request.id, ...rest })
      }
      w.onmessage = ({ data }: MessageEvent<Response>) => {
        if (data.id !== request.id) return
        settle()
        resolve(data)
      }
      w.onerror = () => fail({ status: 'error', warnings: [], error: 'internal' })
      w.postMessage(request)
      timer = setTimeout(() => fail({ status: 'unknown', warnings: ['limit-time'] }), ms)
    })
  }
}
