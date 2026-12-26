/**
 * Clause learning search. Literals are ±variable, variables count from 1. Only `primary` variables are guessed;
 * the clauses must fix all others once those are set. Returns the values, null if there are none, undefined if
 * time ran out.
 */
export function satisfy(count: number, clauses: number[][], primary: number[], deadline: number): boolean[] | null | undefined {
  const value = new Int8Array(count + 1)
  const level = new Int32Array(count + 1)
  const reason: (number[] | undefined)[] = []
  const activity = new Float64Array(count + 1)
  const watches: number[][][] = Array.from({ length: 2 * count + 2 }, () => [])
  const trail: number[] = []
  const starts: number[] = []
  let head = 0
  let bump = 1

  const slot = (l: number) => (l > 0 ? 2 * l : 1 - 2 * l)
  const now = (l: number) => (l > 0 ? value[l]! : -value[-l]!)
  const set = (l: number, why?: number[]) => {
    const v = Math.abs(l)
    value[v] = l > 0 ? 1 : -1
    level[v] = starts.length
    reason[v] = why
    trail.push(l)
  }
  const watch = (clause: number[]) => {
    watches[slot(clause[0]!)]!.push(clause)
    watches[slot(clause[1]!)]!.push(clause)
  }
  /** Draws all forced conclusions; returns a violated clause if there is one. */
  const propagate = (): number[] | undefined => {
    while (head < trail.length) {
      const gone = -trail[head++]!
      const list = watches[slot(gone)]!
      let kept = 0
      for (let i = 0; i < list.length; i++) {
        const c = list[i]!
        if (c[0] === gone) [c[0], c[1]] = [c[1]!, gone]
        if (now(c[0]!) !== 1) {
          let k = 2
          while (k < c.length && now(c[k]!) === -1) k++
          if (k < c.length) {
            ;[c[1], c[k]] = [c[k]!, gone]
            watches[slot(c[1]!)]!.push(c)
            continue
          }
          if (now(c[0]!) === -1) {
            while (i < list.length) list[kept++] = list[i++]!
            list.length = kept
            return c
          }
          set(c[0]!, c)
        }
        list[kept++] = c
      }
      list.length = kept
    }
  }
  const undo = (to: number) => {
    for (const l of trail.splice(starts[to]!)) value[Math.abs(l)] = 0
    starts.length = to
    head = trail.length
  }
  /** The clause that would have avoided this conflict, its new conclusion first. */
  const learn = (conflict: number[]) => {
    const seen = new Set<number>()
    const learnt = [0]
    let open = 0
    let at = trail.length
    for (let clause = conflict, skip = 0; ; ) {
      for (const l of clause) {
        const v = Math.abs(l)
        if (l === skip || seen.has(v) || !level[v]) continue
        seen.add(v)
        activity[v]! += bump
        if (level[v] === starts.length) open++
        else learnt.push(l)
      }
      do at--
      while (!seen.has(Math.abs(trail[at]!)))
      skip = trail[at]!
      if (!--open) {
        learnt[0] = -skip
        return learnt
      }
      clause = reason[Math.abs(skip)]!
    }
  }

  for (const raw of clauses) {
    const clause = [...new Set(raw)]
    if (clause.some((l) => clause.includes(-l))) continue
    if (clause.length > 1) watch(clause)
    else if (!clause.length || now(clause[0]!) === -1) return null
    else if (!now(clause[0]!)) set(clause[0]!, clause)
  }

  for (let conflicts = 0, restart = 100, turns = 0; ; turns++) {
    if (turns % 64 === 0 && performance.now() > deadline) return undefined
    const conflict = propagate()
    if (conflict) {
      if (!starts.length) return null
      const learnt = learn(conflict)
      let back = 0
      for (let i = 1; i < learnt.length; i++) {
        const l = level[Math.abs(learnt[i]!)]!
        if (l > back) {
          back = l
          ;[learnt[1], learnt[i]] = [learnt[i]!, learnt[1]!]
        }
      }
      undo(back)
      if (learnt.length > 1) watch(learnt)
      set(learnt[0]!, learnt)
      if ((bump *= 1.05) > 1e100) {
        for (let v = 1; v <= count; v++) activity[v]! *= 1e-100
        bump *= 1e-100
      }
      if (++conflicts >= restart) {
        conflicts = 0
        restart *= 1.5
        if (starts.length) undo(0)
      }
      continue
    }
    let next = 0
    for (const v of primary) if (!value[v] && (!next || activity[v]! > activity[next]!)) next = v
    if (!next) return Array.from(value, (v) => v > 0)
    starts.push(trail.length)
    set(-next)
  }
}
