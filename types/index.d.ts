export type Stats = {
  startedAt: number
  prompts: number
  tools: number
  turnStartedAt: number
  lastTurnSec: number | null
  files: string[]
  edits: number
}

export type GitInfo =
  | { kind: 'repo'; repo: string; branch: string; ahead: number; behind: number; staged: number; changed: number; untracked: number }
  | { kind: 'none'; dir: string }

export type ProjectRow = { name: string; next: string; blocker: string }

export type PlanStatus = 'pending' | 'in_progress' | 'completed'
export type PlanItem = { content: string; status: PlanStatus }

export type MyTask = { id: string; text: string; isDone: boolean }

declare module 'claude-code' {
  interface PluginState {
    'nebula-hub': {
      stats: Shaped<Stats>
      now: number
      isBandHidden: boolean
      theme: string
      git: Shaped<GitInfo | null>
      projects: Shaped<ProjectRow[] | null>
      plan: Shaped<PlanItem[]>
      tasks: Shaped<MyTask[]>
    }
  }
}
