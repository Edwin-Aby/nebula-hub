import type { GitInfo, PlanItem, PlanStatus, ProjectRow } from '../types'

// Pure helpers: parsing and formatting. No engine calls, so they are easy to test.

export const fmtDuration = (ms: number): string => {
  const m = Math.max(0, Math.floor(ms / 60000))
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`
}

export const fmtSeconds = (s: number): string => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`)

export const baseName = (p: string): string => p.split(/[\\/]/).pop() ?? p

export const dirName = (p: string): string => {
  const i = Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\'))
  return i > 0 ? p.slice(0, i) : p
}

export const clip = (s: string, n: number): string => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

// Reads the "## Active" table of PROJECT_STATUS.md: | Project | State | Next step | Blocker |
export const parseProjects = (md: string): ProjectRow[] => {
  const start = md.indexOf('## Active')
  if (start < 0) {
    return []
  }
  const rest = md.slice(start + 9)
  const end = rest.search(/\n## /)
  const rows: ProjectRow[] = []
  for (const line of (end < 0 ? rest : rest.slice(0, end)).split('\n')) {
    const cells = line.split('|').map(c => c.trim())
    // A row is "| a | b | c | d |": 6 parts, skipping the header and the --- divider.
    if (cells.length < 6 || cells[1] === 'Project' || /^-+$/.test(cells[1] ?? '')) {
      continue
    }
    const name = (cells[1] ?? '').replace(/\s*\(`[^`]*`\)/g, '').replace(/`/g, '')
    rows.push({ name, next: cells[3] ?? '', blocker: cells[4] ?? '' })
  }
  return rows
}

export const isBlocked = (blocker: string): boolean => !/^(none|-|—)?\.?$/i.test(blocker.trim().split(/[.;]/)[0] ?? '')

// Parses `git status --porcelain=v1 -b`.
export const parseGit = (repo: string, out: string): GitInfo => {
  const lines = out.split('\n').filter(l => l.length > 0)
  const head = lines[0] ?? ''
  const branch = /^## (?:No commits yet on )?([^.\s]+)/.exec(head)?.[1] ?? 'detached'
  const ahead = Number(/ahead (\d+)/.exec(head)?.[1] ?? 0)
  const behind = Number(/behind (\d+)/.exec(head)?.[1] ?? 0)
  let staged = 0
  let changed = 0
  let untracked = 0
  for (const l of lines.slice(1)) {
    if (l.startsWith('??')) {
      untracked += 1
      continue
    }
    if (l[0] !== ' ') staged += 1
    if (l[1] !== ' ') changed += 1
  }
  return { kind: 'repo', repo, branch, ahead, behind, staged, changed, untracked }
}

// Claude's task list: TodoWrite (`todos`) or the desktop app's update_plan (`items`, `advance`, `done`, `start`).
export const nextPlan = (plan: PlanItem[], input: Record<string, unknown>): PlanItem[] => {
  const asItems = (list: unknown): PlanItem[] | null =>
    Array.isArray(list)
      ? list.flatMap(x => {
          const o = x as { content?: unknown; status?: unknown }
          const status: PlanStatus = o.status === 'completed' || o.status === 'in_progress' ? o.status : 'pending'
          return typeof o.content === 'string' ? [{ content: o.content, status }] : []
        })
      : null
  const replaced = asItems(input.items) ?? asItems(input.todos)
  let out = replaced ?? plan
  const set = (i: number, status: PlanStatus) => {
    out = out.map((it, j) => (j === i ? { ...it, status } : it))
  }
  if (input.advance === true) {
    const cur = out.findIndex(it => it.status === 'in_progress')
    if (cur >= 0) set(cur, 'completed')
    const nxt = out.findIndex(it => it.status === 'pending')
    if (nxt >= 0) set(nxt, 'in_progress')
  }
  if (Array.isArray(input.done)) {
    for (const n of input.done) if (typeof n === 'number') set(n - 1, 'completed')
  }
  if (typeof input.start === 'number') {
    set(input.start - 1, 'in_progress')
  }
  return out
}
