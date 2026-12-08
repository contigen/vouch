// Property 5: Trace completeness. Validates: Requirements 12.1, 12.2, 12.3
// Reads tests/ux-trace.json and checks it against the source tree and tasks.md.
// Open gaps and planned states only fail the run in final mode (UX_TRACE_FINAL=1, set by task 22).
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '..')
const FINAL = process.env.UX_TRACE_FINAL === '1'

interface Node {
  node: string
  states: string[]
  files: string[]
  selectors: string[]
  status: string
  gap?: string
  closedBy?: string[]
}
interface ImplState {
  screen: string
  state: string
  node: string
  file?: string
  selector?: string
}
interface PlannedState {
  screen: string
  state: string
  node: string
  closedBy?: string[]
}
interface Trace {
  nodes: Node[]
  implementedStates: ImplState[]
  plannedStates: PlannedState[]
}

/** Task ids marked done in tasks.md, for example "20.1" from `- [x] 20.1 ...`. */
export function completedTasks(tasksMd: string): Set<string> {
  const done = new Set<string>()
  for (const m of tasksMd.matchAll(/^\s*- \[x\]\*?\s+(\d+(?:\.\d+)?)[. ]/gim))
    done.add(m[1])
  return done
}

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Static lookup of a `testid=` or `#id` selector in source text. Other selector kinds return null. */
export function selectorFound(
  selector: string,
  source: string,
): boolean | null {
  const tid = /^testid=(.+)$/.exec(selector)
  const id = /^#([A-Za-z][\w-]*)$/.exec(selector)
  const value = tid ? tid[1] : id ? id[1] : null
  if (value === null || /[<>\s]/.test(value)) return null
  const attr = tid ? 'data-testid' : '\\bid'
  const re = new RegExp(`${attr}\\s*[=:]\\s*\\{?\\s*["'\`]${esc(value)}["'\`]`)
  if (re.test(source)) return true
  // An id held in a constant, such as `const titleId = 'connect-card-title'`.
  return (
    !tid && new RegExp(`\\w*Id\\s*=\\s*["'\`]${esc(value)}["'\`]`).test(source)
  )
}

/** Returns a list of failure messages. Empty means the trace is complete. */
export function checkTrace(
  trace: Trace,
  read: (file: string) => string | null,
  tasksMd: string,
  final: boolean,
): string[] {
  const errors: string[] = []
  const done = completedTasks(tasksMd)
  const nodeIds = new Set(trace.nodes.map(n => n.node))

  for (const n of trace.nodes) {
    if (!n.states?.length) errors.push(`node ${n.node} has no state`)
    if (!n.files?.length) errors.push(`node ${n.node} lists no files`)
    for (const f of n.files ?? []) {
      if (read(f) === null) errors.push(`node ${n.node}: file not found: ${f}`)
    }
    for (const s of n.selectors ?? []) {
      if (!/^(testid=|#)/.test(s)) continue
      const sources = (n.files ?? [])
        .map(read)
        .filter((x): x is string => x !== null)
      const hits = sources.map(src => selectorFound(s, src))
      if (hits.every(h => h === null)) continue
      if (!hits.some(h => h === true)) {
        errors.push(
          `node ${n.node}: selector ${s} not found in ${n.files.join(', ')}`,
        )
      }
    }
    if (n.status === 'gap' || (n.status === 'non-ui' && n.gap)) {
      if (!n.closedBy?.length)
        errors.push(`node ${n.node}: gap has no closedBy`)
      if (final) errors.push(`node ${n.node}: gap still open: ${n.gap}`)
    }
  }

  for (const s of trace.implementedStates) {
    if (!s.node || !nodeIds.has(s.node)) {
      errors.push(
        `implemented state ${s.screen} ${s.state} maps to no node (${s.node ?? 'none'})`,
      )
      continue
    }
    if (s.file) {
      const src = read(s.file)
      if (src === null)
        errors.push(
          `state ${s.state} (node ${s.node}): file not found: ${s.file}`,
        )
      else if (s.selector && selectorFound(s.selector, src) === false) {
        errors.push(
          `state ${s.state} (node ${s.node}): selector ${s.selector} not found in ${s.file}`,
        )
      }
    }
  }

  for (const p of trace.plannedStates) {
    const label = `planned state ${p.state} (node ${p.node})`
    if (!nodeIds.has(p.node)) errors.push(`${label} maps to no node`)
    if (!p.closedBy?.length) {
      errors.push(`${label} has no closedBy`)
      continue
    }
    if (final) errors.push(`${label} is still planned`)
    else if (p.closedBy.every(t => done.has(t))) {
      errors.push(
        `${label} is still planned but its closing task ${p.closedBy.join(', ')} is complete`,
      )
    }
  }
  return errors
}

const readRel = (file: string): string | null => {
  const p = path.join(ROOT, file)
  return existsSync(p) ? readFileSync(p, 'utf8') : null
}

describe('UX trace completeness', () => {
  const trace: Trace = JSON.parse(
    readFileSync(path.join(ROOT, 'tests/ux-trace.json'), 'utf8'),
  )
  const tasksMd = readFileSync(
    path.join(ROOT, '.kiro/specs/glaze-ui/tasks.md'),
    'utf8',
  )

  it(`has no trace errors (${FINAL ? 'final' : 'incremental'} mode)`, () => {
    expect(checkTrace(trace, readRel, tasksMd, FINAL)).toEqual([])
  })

  it('fails with the node or state name on a broken fixture', () => {
    const broken: Trace = {
      nodes: [
        {
          node: 'X1',
          states: [],
          files: ['missing/file.tsx'],
          selectors: ['#nope'],
          status: 'ok',
        },
        {
          node: 'X2',
          states: ['s:a'],
          files: ['tests/ux-trace.json'],
          selectors: [],
          status: 'gap',
        },
      ],
      implementedStates: [{ screen: 'S1', state: 'orphan:state', node: 'ZZ' }],
      plannedStates: [
        { screen: 'S1', state: 'late:state', node: 'X2', closedBy: ['1'] },
      ],
    }
    const msgs = checkTrace(broken, readRel, '- [x] 1. Done', false).join('\n')
    expect(msgs).toContain('node X1 has no state')
    expect(msgs).toContain('node X1: file not found: missing/file.tsx')
    expect(msgs).toContain('node X2: gap has no closedBy')
    expect(msgs).toContain('implemented state S1 orphan:state maps to no node')
    expect(msgs).toContain(
      'planned state late:state (node X2) is still planned but its closing task 1 is complete',
    )
  })

  it('reports open gaps only in final mode', () => {
    const t: Trace = {
      nodes: [
        {
          node: 'G1',
          states: ['a'],
          files: ['tests/ux-trace.json'],
          selectors: [],
          status: 'gap',
          gap: 'x',
          closedBy: ['99'],
        },
      ],
      implementedStates: [],
      plannedStates: [
        { screen: 'S1', state: 'p', node: 'G1', closedBy: ['99'] },
      ],
    }
    expect(checkTrace(t, readRel, '', false)).toEqual([])
    const final = checkTrace(t, readRel, '', true).join('\n')
    expect(final).toContain('node G1: gap still open')
    expect(final).toContain('planned state p (node G1) is still planned')
  })
})
