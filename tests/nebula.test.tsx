import { describe, expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { continueText, finishPlan, firstPoint, forecast, isBlocked, limitName, nextPlan, parseGit, parseProjects, untilReset, waitingFirst } from '../hooks/data'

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


const USAGE = {
  startedAt: 0, context: { window: 200_000, percent: 42 },
  rateLimits: [{ kind: 'five_hour', percentUsed: 80, resetsAt: new Date(1_700_000_000_000 + 2 * 3_600_000).toISOString() }],
}
const AGENTS = [
  { id: 'a', type: 'builder', description: 'settings page', status: 'running' },
  { id: 'b', type: 'finder', description: 'old search', status: 'completed' },
]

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
  on('session.usage', () => ({ value: USAGE }) as never)
  on('agent.list', () => ({ value: AGENTS }) as never)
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
    expect(await ui.find({ type: 'Button', text: /^Review$/ })).toBeDefined()
    expect(await ui.find({ type: 'Button', text: /Default/ })).toBeDefined()
    for (const empty of [/My tasks/, /^Git/, /Recent files/]) expect(await ui.find({ type: 'Text', text: empty })).toBeUndefined()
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

test("the strip shares another mod's line, and stands alone without one", async ($, on) => {
  on('ui.render', { component: 'AbovePromptList' }, ($, e) => {
    const { Box } = $.ui.resolve(e)
    return <Box key="stack" flexDirection="column">{e.props.rows.map(row => row.tree)}</Box>
  })
  const row = (plugin: string, text: string) => ({ plugin, tree: { type: 'Text', props: {}, children: [text] } })
  const draw = async (rows: unknown[], surface = 'desktop') => {
    const ui = await $.ui.mount({
      plugin: 'nebula-hub', component: 'AbovePromptList', surface,
      props: { rows, hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 100, scroll: { offset: 0, bodyRows: 10 }, view: {} },
    } as never)
    const texts = (await ui.findAll({ type: 'Text' })).map(x => x.text)
    const boxes = (await ui.findAll({ type: 'Box' })).length
    const hubs = (await ui.findAll({ type: 'Button', text: /Hub/ })).length
    await ui.unmount()
    return { texts, boxes, hubs }
  }
  const hub = row('nebula-hub', 'hub')
  const shared = await draw([hub, row('agent-monitor', 'agents')])
  expect(shared.texts).toEqual(['agents']) // its own row is left out: a Hub button takes its place
  expect(shared.boxes).toBe(3) // the shared line, its left side, the stack
  expect(shared.hubs).toBe(1)
  expect((await draw([hub])).boxes).toBe(1)
  expect((await draw([hub, row('agent-monitor', 'agents')], 'mobile')).boxes).toBe(1)
})

test('a finished turn completes the last step, but not a list with steps still to do', () => {
  expect(finishPlan([{ content: 'a', status: 'completed' }, { content: 'b', status: 'in_progress' }]).map(x => x.status)).toEqual(['completed', 'completed'])
  const open = [{ content: 'a', status: 'in_progress' as const }, { content: 'b', status: 'pending' as const }]
  expect(finishPlan(open)).toEqual(open)
})

test('project rows are cleaned, and waiting ones come first', () => {
  const rows = waitingFirst(parseProjects([
    '## Active', '| Project | State | Next step | Blocker |', '|---|---|---|---|',
    '| Game (`a/b`, GitHub `me/game`) | ok | Run `/context` **now** | None |',
    '| Site | ok | [Ship](https://x.y) it | Your review |',
  ].join('\n')))
  expect(rows).toEqual([
    { name: 'Site', next: 'Ship it', blocker: 'Your review' },
    { name: 'Game', next: 'Run /context now', blocker: 'None' },
  ])
  expect(continueText(rows[0]!)).toBe('Continue Site. Next step: Ship it\nWaiting on: Your review')
  expect(untilReset(null, 0)).toBe('')
  expect(['five_hour', 'seven_day', 'seven_day_opus'].map(limitName)).toEqual(['5-hour', 'Week', 'Opus'])
  expect(firstPoint('Visiting sites needs a yes first (unsafe sites see the address)')).toBe('Visiting sites needs a yes first')
  expect(firstPoint('Drive 135.0.1 installed to read accounts: two left')).toBe('Drive 135.0.1 installed to read accounts')
  expect(firstPoint('(optional) review')).toBe('(optional) review')
})

test('Now shows live agents and limits; projects show three, then all; Continue fills the prompt', { timeoutMs: 30000 }, async ($, on) => {
  const table = ['A', 'B', 'C', 'D'].map(n => `| ${n} | ok | Step ${n} | ${n === 'D' ? 'Review' : 'None'} |`).join('\n')
  const fills: string[] = []
  on('prompt.fill', (_, e) => (fills.push(e.text), { isFilled: true }) as never)
  stubEngine(on, `## Active\n| Project | State | Next step | Blocker |\n|---|---|---|---|\n${table}\n`)
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const all = (await ui.findAll({ type: 'Text' })).map(x => x.text).join(' | ')
  expect(all).toContain('settings page')
  expect(all).not.toContain('old search')
  expect(all).toContain('42%')
  expect(all).toContain('80%')
  expect(all).toContain('resets 2h')
  expect(all).toContain('At this pace, the 5-hour limit runs out in about 45m, 1h before it resets')
  expect(all).not.toContain('Step C')
  await ui.press({ key: 'proj-go-0' } as never)
  expect(fills).toEqual(['Continue D. Next step: Step D\nWaiting on: Review'])
  await ui.press({ key: 'proj-all' } as never)
  expect(await ui.find({ type: 'Text', text: /Step C/ })).toBeDefined()
  await ui.unmount()
})

test('the panel says all steps are done once the turn ends well', { timeoutMs: 30000 }, async ($, on) => {
  mock.clock(on, { now: 1_700_000_000_000 })
  stubWithoutClock(on)
  await $.session.start({ cwd: '/work', surface: 'desktop', isInteractive: true })
  const callTool = $.tool.call as unknown as (input: Record<string, unknown>) => Promise<unknown>
  await callTool({ tool: 'TodoWrite', todos: [{ content: 'Only step', status: 'in_progress' }] })
  await ($ as any).turn.complete({ turnId: 't1', answer: '', durationMs: 1, reason: 'answer', isAborted: false })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /All steps done/ })).toBeDefined()
  await ui.unmount()
})

test('the forecast speaks only when a limit would run out before its reset', () => {
  const HOUR = 3_600_000
  const inHours = (h: number) => new Date(h * HOUR).toISOString()
  // Weekly, 3 days in: 60% used runs out in 2 days, 2 days early; 37% lasts the week.
  expect(forecast('seven_day', 60, inHours(96), 0)).toBe('At this pace, the weekly limit runs out in about 2 days, 2 days before it resets')
  expect(forecast('seven_day', 37, inHours(96), 0)).toBe('')
  expect(forecast('five_hour', 20, inHours(4.8), 0)).toBe('') // too early to judge
  expect(forecast('five_hour', 100, inHours(2), 0)).toBe('') // already out
  expect(forecast('five_hour', 0, inHours(2), 0)).toBe('')
  expect(forecast('five_hour', 80, null, 0)).toBe('')
  expect(forecast('other', 80, inHours(2), 0)).toBe('')
})
