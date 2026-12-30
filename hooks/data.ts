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

// Markdown marks removed: [text](link), **bold** and `code` become plain words.
export const plain = (s: string): string => s.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/\*\*|`/g, '').trim()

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
    const name = plain((cells[1] ?? '').replace(/\s*\([^()]*`[^()]*\)/g, '')) // drop "(`folder/path`)"
    rows.push({ name, next: plain(cells[3] ?? ''), blocker: plain(cells[4] ?? '') })
  }
  return rows
}

export const isBlocked = (blocker: string): boolean => !/^(none|-|—)?\.?$/i.test(blocker.trim().split(/[.;]/)[0] ?? '')

// The first point of a long note: up to a bracket or the end of a clause.
export const firstPoint = (s: string): string => s.split(/\s\(|[.;:]\s/)[0]?.trim() || s

// Rows that need the person come first; otherwise the file's own order stays.
export const waitingFirst = (rows: ProjectRow[]): ProjectRow[] => [
  ...rows.filter(r => isBlocked(r.blocker)),
  ...rows.filter(r => !isBlocked(r.blocker)),
]

export const continueText = (r: ProjectRow): string =>
  `Continue ${r.name}.${r.next === '' ? '' : ` Next step: ${r.next}`}${isBlocked(r.blocker) ? `\nWaiting on: ${r.blocker}` : ''}`

export const untilReset = (resetsAt: string | null, now: number): string => {
  const minutes = resetsAt === null ? NaN : Math.round((Date.parse(resetsAt) - now) / 60000)
  if (!(minutes > 0)) return ''
  if (minutes < 60) return `resets ${minutes}m`
  return minutes < 2880 ? `resets ${Math.round(minutes / 60)}h` : `resets ${Math.round(minutes / 1440)}d`
}

const LIMIT_NAMES: Record<string, string> = { five_hour: '5-hour', seven_day: 'Week' }

// A limit this mod doesn't know shows its last word: "seven_day_opus" is "Opus".
export const limitName = (kind: string): string => {
  const word = kind.split('_').pop() ?? kind
  return LIMIT_NAMES[kind] ?? clip(`${word.charAt(0).toUpperCase()}${word.slice(1)}`, 7)
}

const HOUR = 3_600_000
const LIMIT_WINDOWS: Record<string, { ms: number; name: string }> = {
  five_hour: { ms: 5 * HOUR, name: '5-hour' },
  seven_day: { ms: 168 * HOUR, name: 'weekly' },
}
const MIN_ELAPSED = 0.1 // before a tenth of the window has passed, the pace is a guess

const about = (ms: number): string => {
  const minutes = Math.max(1, Math.round(ms / 60000))
  if (minutes < 60) return `${minutes}m`
  const hours = Math.round(minutes / 60)
  return hours < 48 ? `${hours}h` : `${Math.round(hours / 24)} days`
}

// Average pace since the window opened, carried forward. Empty unless it runs out before the reset.
export const forecast = (kind: string, percent: number, resetsAt: string | null, now: number): string => {
  const span = LIMIT_WINDOWS[kind]
  const left = resetsAt === null ? NaN : Date.parse(resetsAt) - now
  if (span === undefined || !(left > 0) || percent <= 0 || percent >= 100) return ''
  const elapsed = span.ms - left
  if (elapsed < span.ms * MIN_ELAPSED) return ''
  const untilFull = ((100 - percent) * elapsed) / percent
  return untilFull < left ? `At this pace, the ${span.name} limit runs out in about ${about(untilFull)}, ${about(left - untilFull)} before it resets` : ''
}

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

// The last step stays in progress until the turn ends well; then the list is done.
export const finishPlan = (plan: PlanItem[]): PlanItem[] =>
  plan.some(it => it.status === 'pending') ? plan : plan.map(it => ({ ...it, status: 'completed' }))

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
