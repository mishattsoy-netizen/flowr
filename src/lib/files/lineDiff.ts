/**
 * Line diff for the pane's diff tab (Slice 5m.8c): pure, no dependencies.
 * LCS over lines with a size guard, then unchanged runs collapsed to `context` lines around changes.
 */

export type DiffLine =
  | { type: 'same'; text: string; oldNo: number; newNo: number }
  | { type: 'add'; text: string; newNo: number }
  | { type: 'del'; text: string; oldNo: number }
  | { type: 'gap'; count: number }

export interface DiffStats {
  added: number
  removed: number
}

const MAX_LCS_CELLS = 4_000_000

function splitLines(text: string): string[] {
  if (text === '') return []
  const lines = text.replace(/\r\n/g, '\n').split('\n')
  // A trailing newline does not create an extra empty line.
  if (lines.length > 1 && lines[lines.length - 1] === '') lines.pop()
  return lines
}

/** Raw diff operations: 'same' | 'add' | 'del' in reading order. */
export function diffOps(before: string, after: string): Array<{ type: 'same' | 'add' | 'del'; text: string }> {
  const a = splitLines(before)
  const b = splitLines(after)
  const ops: Array<{ type: 'same' | 'add' | 'del'; text: string }> = []
  if (!a.length && !b.length) return ops
  if (!a.length) return b.map((text) => ({ type: 'add' as const, text }))
  if (!b.length) return a.map((text) => ({ type: 'del' as const, text }))

  // Trim common prefix/suffix first — keeps the DP table small for the usual small edits.
  let start = 0
  while (start < a.length && start < b.length && a[start] === b[start]) start++
  let endA = a.length - 1
  let endB = b.length - 1
  while (endA >= start && endB >= start && a[endA] === b[endB]) {
    endA--
    endB--
  }
  const midA = a.slice(start, endA + 1)
  const midB = b.slice(start, endB + 1)
  for (let i = 0; i < start; i++) ops.push({ type: 'same', text: a[i] })

  if (midA.length * midB.length > MAX_LCS_CELLS) {
    // Too large to diff precisely: show the changed block as removed + added.
    for (const t of midA) ops.push({ type: 'del', text: t })
    for (const t of midB) ops.push({ type: 'add', text: t })
  } else {
    const n = midA.length
    const m = midB.length
    const dp: Uint32Array[] = []
    for (let i = 0; i <= n; i++) dp.push(new Uint32Array(m + 1))
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        dp[i][j] = midA[i] === midB[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (midA[i] === midB[j]) {
        ops.push({ type: 'same', text: midA[i] })
        i++
        j++
      } else if (dp[i + 1][j] >= dp[i][j + 1]) {
        ops.push({ type: 'del', text: midA[i] })
        i++
      } else {
        ops.push({ type: 'add', text: midB[j] })
        j++
      }
    }
    while (i < n) ops.push({ type: 'del', text: midA[i++] })
    while (j < m) ops.push({ type: 'add', text: midB[j++] })
  }

  for (let k = endA + 1; k < a.length; k++) ops.push({ type: 'same', text: a[k] })
  return ops
}

export function diffStats(before: string, after: string): DiffStats {
  let added = 0
  let removed = 0
  for (const op of diffOps(before, after)) {
    if (op.type === 'add') added++
    else if (op.type === 'del') removed++
  }
  return { added, removed }
}

/** Unified diff rows with line numbers; unchanged runs far from any change collapse into gaps. */
export function diffLines(before: string, after: string, context = 3): DiffLine[] {
  const ops = diffOps(before, after)
  const keep = new Array<boolean>(ops.length).fill(false)
  for (let i = 0; i < ops.length; i++) {
    if (ops[i].type === 'same') continue
    for (let k = Math.max(0, i - context); k <= Math.min(ops.length - 1, i + context); k++) keep[k] = true
  }
  const out: DiffLine[] = []
  let oldNo = 1
  let newNo = 1
  let gap = 0
  for (let i = 0; i < ops.length; i++) {
    const op = ops[i]
    if (op.type === 'same' && !keep[i]) {
      gap++
      oldNo++
      newNo++
      continue
    }
    if (gap > 0) {
      out.push({ type: 'gap', count: gap })
      gap = 0
    }
    if (op.type === 'same') {
      out.push({ type: 'same', text: op.text, oldNo: oldNo++, newNo: newNo++ })
    } else if (op.type === 'add') {
      out.push({ type: 'add', text: op.text, newNo: newNo++ })
    } else {
      out.push({ type: 'del', text: op.text, oldNo: oldNo++ })
    }
  }
  if (gap > 0) out.push({ type: 'gap', count: gap })
  return out
}
