import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { isBlocked, nextPlan, parseGit, parseProjects } from '../hooks/data'

describe('parsers', () => {
  test('reads the Active table of PROJECT_STATUS.md', async () => {
    const md = [
      '# Project status', '', '## Active', '',
      '| Project | State | Next step | Blocker |',
      '|---|---|---|---|',
      '| Website (`apps/web`) | Live | Add a contact form | None |',
      '| Mobile app (`apps/mobile`) | Beta | Ship to testers | Waiting for store review |',
      '', '## Finished or waiting', '| Docs | done | x |',
    ].join('\n')
    const rows = parseProjects(md)
    expect(rows.length).toBe(2)
    expect(rows[0]?.name).toBe('Website')
    expect(rows[0]?.next).toBe('Add a contact form')
    expect(isBlocked(rows[0]?.blocker ?? '')).toBe(false)
    expect(isBlocked(rows[1]?.blocker ?? '')).toBe(true)
    expect(isBlocked('None. Keep an eye on costs')).toBe(false)
  })

  test('reads git status', async () => {
    const g = parseGit('app', '## main...origin/main [ahead 2, behind 1]\n M a.ts\nM  b.ts\nMM c.ts\n?? d.ts\n')
    expect(g).toEqual({ kind: 'repo', repo: 'app', branch: 'main', ahead: 2, behind: 1, staged: 2, changed: 2, untracked: 1 })
    const clean = parseGit('app', '## dev\n')
    expect(clean.kind === 'repo' && clean.branch).toBe('dev')
  })

  test('follows the task list through items, advance, done and start', async () => {
    let p = nextPlan([], { items: [{ content: 'a', status: 'in_progress' }, { content: 'b', status: 'pending' }, { content: 'c', status: 'pending' }] })
    p = nextPlan(p, { advance: true })
    expect(p.map(x => x.status)).toEqual(['completed', 'in_progress', 'pending'])
    p = nextPlan(p, { done: [2], start: 3 })
    expect(p.map(x => x.status)).toEqual(['completed', 'completed', 'in_progress'])
    const todo = nextPlan(p, { todos: [{ content: 'x', status: 'completed' }] })
    expect(todo).toEqual([{ content: 'x', status: 'completed' }])
  })
})


// Stands in for the engine beneath the mod, so session.start runs for real.
const stubEngine = (on: Parameters<TestBody>[1], status: string, asked: string[] = []) => {
  on('clock.now', () => ({ value: 1_700_000_000_000 }))
  on('clock.every', () => ({ value: undefined }))
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('theme.set', () => ({ value: { isDrawn: true as const, requestId: 'test' } }))
  on('session.cwd', () => ({ value: '/work' }))
  on('fs.read', (_, e) => {
    asked.push(String(e.path))
    return { value: status }
  })
  on('process.run', () => ({ value: { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
}

const PANE = {
  plugin: 'nebula-hub',
  component: 'Pane',
  requestId: 'mission-control',
  props: { title: 'Mission Control', isFocused: false, bodyColumns: 48, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

test('the pane draws its tiles on every surface', async ($, on) => {
  stubEngine(on, '## Active\n| Project | State | Next step | Blocker |\n|---|---|---|---|\n| Demo | ok | Ship it | None |\n')

  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /Mission Control/ }))?.text).toContain('Mission Control')
    expect(await ui.find({ type: 'Text', text: /Quick actions/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', text: /Default/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Focus/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /Demo/ })).toBeDefined()
    await ui.unmount()
  }
})

test('right-clicking selected text offers the three actions', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine</Text>
  })
  const ui = await $.ui.mount({
    plugin: 'nebula-hub',
    component: 'ContextMenu',
    surface: 'desktop',
    props: { selection: { text: 'const x = 1' } },
  } as never)
  expect(await ui.find({ type: 'Button', text: /Explain this/ })).toBeDefined()
  expect(await ui.find({ type: 'Button', text: /Turn into a task/ })).toBeDefined()
  await ui.unmount()
})

test('the Projects tile reads the file the statusFile option names', { options: { statusFile: 'docs/STATUS.md' } }, async ($, on) => {
  const asked: string[] = []
  stubEngine(on, '## Active\n| Project | State | Next step | Blocker |\n|---|---|---|---|\n| Site | ok | Ship | Review |\n', asked)

  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(asked.some(p => p.replace(/\\/g, '/').endsWith('/work/docs/STATUS.md'))).toBe(true)
  expect(await ui.find({ type: 'Text', text: /1 waiting on you/ })).toBeDefined()
  await ui.unmount()
})

// Stubs for tests that drive time with the mock clock (so no clock stubs here).
const stubWithoutClock = (on: Parameters<TestBody>[1]) => {
  const toasts: string[] = []
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.toast', (_, e) => (toasts.push(String(e.text)), { value: undefined }) as never)
  on('theme.set', () => ({ value: { isDrawn: true as const, requestId: 'test' } }))
  on('session.cwd', () => ({ value: '/work' }))
  on('fs.read', () => { throw new Error('no status file') })
  on('process.run', () => ({ value: { exitCode: 128, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }) as never)
  on('turn.complete', () => ({ text: '' }) as never)
  on('tool.call', () => ({ result: {} }) as never)
  return toasts
}

test('a subagent finishing does not count as the end of the turn', { timeoutMs: 30000 }, async ($, on) => {
  const time = mock.clock(on, { now: 1_700_000_000_000 })
  const toasts = stubWithoutClock(on)
  const turn = ($ as any).turn
  const done = (more: object) => ({ turnId: 't1', answer: '', durationMs: 1, isError: false, reason: 'answer', isAborted: false, ...more })
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })

  await turn.start({ turnId: 't1', text: 'build it' })
  await time.advance(90_000)
  await turn.complete(done({ turnId: 'h1', agentId: 'helper' })) // the subagent ends
  expect(toasts.filter(t => t.includes('Claude finished'))).toEqual([])

  await turn.complete(done({})) // the main turn ends
  expect(toasts.filter(t => t.includes('Claude finished'))).toEqual(['✓ Claude finished, took 1m 30s'])
})

test("a subagent's task list does not replace Claude's checklist", { timeoutMs: 30000 }, async ($, on) => {
  mock.clock(on, { now: 1_700_000_000_000 })
  stubWithoutClock(on)
  const callTool = $.tool.call as unknown as (input: Record<string, unknown>) => Promise<unknown>
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })

  await callTool({ tool: 'TodoWrite', todos: [{ content: 'Main step', status: 'in_progress' }] })
  await callTool({ tool: 'TodoWrite', agentId: 'helper', todos: [{ content: 'Helper step', status: 'pending' }] }).catch(() => undefined)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Main step/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /Helper step/ })).toBeUndefined()
  await ui.unmount()
})
