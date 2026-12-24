import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { MyTask, PlanItem, Stats } from '../types'
import { baseName, clip, dirName, fmtDuration, fmtSeconds, isBlocked, nextPlan, parseGit, parseProjects } from './data'
import { DEFAULT_THEME, lookFor, THEME_IDS, THEMES } from './themes'

// ─── State (redraws whatever reads it) ──────────────────────────────────────
const EMPTY: Stats = { startedAt: 0, prompts: 0, tools: 0, turnStartedAt: 0, lastTurnSec: null, files: [], edits: 0 }
const stats = atom({ plugin: 'nebula-hub', key: 'stats' } as const, EMPTY, { shape: 'stats-3' })
const now = atom({ plugin: 'nebula-hub', key: 'now' } as const, 0)
const isBandHidden = atom({ plugin: 'nebula-hub', key: 'isBandHidden' } as const, false)
const themeId = atom({ plugin: 'nebula-hub', key: 'theme' } as const, DEFAULT_THEME)
const git = atom({ plugin: 'nebula-hub', key: 'git' } as const, null, { shape: 'git-1' })
const projects = atom({ plugin: 'nebula-hub', key: 'projects' } as const, null, { shape: 'projects-1' })
const plan = atom({ plugin: 'nebula-hub', key: 'plan' } as const, [], { shape: 'plan-1' })
const tasks = atom({ plugin: 'nebula-hub', key: 'tasks' } as const, [], { shape: 'tasks-1' })

const PANE = 'mission-control'
const PANE_TITLE = 'Mission Control'
const DEFAULT_STATUS_FILE = 'PROJECT_STATUS.md'
let statusFile = DEFAULT_STATUS_FILE // set from the plugin's `statusFile` option in register
const LONG_TURN_SEC = 60
const MAX_TASKS = 20
const GIT_TIMEOUT_MS = 5000

const QUICK: { key: string; label: string; text: string }[] = [
  { key: 'q-review', label: 'Review changes', text: 'Review the changes I made in this session for bugs and edge cases.' },
  { key: 'q-explain', label: 'Explain code', text: 'Explain how this works, simply: ' },
  { key: 'q-left', label: "What's left?", text: "What's left on this project, and what should I do first?" },
  { key: 'q-tests', label: 'Write tests', text: 'Write tests for the code we just changed and run them.' },
  { key: 'q-polish', label: 'Polish UI', text: 'Look at the UI we built, list its concrete visual flaws, then fix them.' },
  { key: 'q-commit', label: 'Commit msg', text: 'Draft a clear commit message for the current changes.' },
]

// Theme picker: Claude's own look first, then the mod's looks.
const CHOICES = [
  { id: 'default', label: 'Default', emoji: '✨' },
  ...THEME_IDS.map(id => ({ id, label: THEMES[id]!.label, emoji: THEMES[id]!.emoji })),
]

// ─── Actions ────────────────────────────────────────────────────────────────
type $T = EngineInterface

const applyTheme = async ($: $T, id: string) => {
  if (id === 'default') {
    // Claude's own look: no palette, backdrop or bubbles from this mod.
    await $.theme.clear()
    await update($, themeId, () => id)
    await $.store.set('theme', id)
    return
  }
  const safe = THEMES[id] !== undefined ? id : DEFAULT_THEME
  const { look, plain, problem } = lookFor(safe)
  if (problem !== undefined) $.ui.log(problem)
  try {
    await $.theme.set(look)
  } catch (error) {
    $.ui.log(String(error))
    await $.theme.set(plain)
  }
  await update($, themeId, () => safe)
  await $.store.set('theme', safe)
}

let isGitBusy = false
const refreshGit = async ($: $T) => {
  if (isGitBusy) return
  isGitBusy = true
  try {
    const s = await read($, stats)
    const dir = s.files[0] !== undefined ? dirName(s.files[0]) : await $.session.cwd()
    const top = await $.process.run(['git', '-C', dir, 'rev-parse', '--show-toplevel'], { timeoutMs: GIT_TIMEOUT_MS })
    if (top.exitCode !== 0) {
      await update($, git, () => ({ kind: 'none' as const, dir }))
      return
    }
    const root = top.stdout.trim()
    const st = await $.process.run(['git', '-C', root, 'status', '--porcelain=v1', '-b'], { timeoutMs: GIT_TIMEOUT_MS })
    await update($, git, () => parseGit(baseName(root), st.stdout))
  } catch (error) {
    $.ui.log(`nebula-hub git: ${String(error)}`)
  } finally {
    isGitBusy = false
  }
}

const refreshProjects = async ($: $T) => {
  try {
    const md = await $.fs.read(`${await $.session.cwd()}/${statusFile}`)
    await update($, projects, () => parseProjects(typeof md === 'string' ? md : ''))
  } catch {
    await update($, projects, () => null) // no status file in this folder: the tile hides
  }
}

const setTasks = async ($: $T, fn: (l: MyTask[]) => MyTask[]) => {
  await update($, tasks, fn)
  await $.store.set('tasks', await read($, tasks))
}
const addTask = async ($: $T, text: string) => {
  const t = text.trim().replace(/\s+/g, ' ')
  if (t === '') return
  const id = String(await $.clock.now())
  await setTasks($, l => [{ id, text: clip(t, 140), isDone: false }, ...l].slice(0, MAX_TASKS))
  $.ui.toast('Added to My tasks')
}

const tick = async ($: $T) => {
  const at = await $.clock.now()
  await update($, now, () => at)
}

// ─── Hooks ──────────────────────────────────────────────────────────────────
export const register: Register = (on, options) => {
  const opt = options.statusFile
  statusFile = typeof opt === 'string' && opt.trim() !== '' ? opt.trim().replace(/\\/g, '/') : DEFAULT_STATUS_FILE

  on('session.start', async ($, e, next) => {
    const at = await $.clock.now()
    await update($, stats, s => (s.startedAt === 0 ? { ...s, startedAt: at } : s))
    await update($, now, () => at)
    $.clock.every(60000, () => tick($)) // the only timer: one redraw a minute

    const saved = await $.store.get('theme')
    await applyTheme($, typeof saved === 'string' ? saved : DEFAULT_THEME)

    if ((await read($, tasks)).length === 0) {
      const stored = await $.store.get('tasks')
      if (Array.isArray(stored)) await update($, tasks, () => stored as MyTask[])
    }
    for (const c of [
      { name: 'hub', description: 'Open the Mission Control pane' },
      { name: 'nebula', description: `Switch theme: ${CHOICES.map(c => c.id).join(', ')}`, argumentHint: '[name]' },
      { name: 'task', description: 'Add a task to My tasks', argumentHint: '<text>' },
    ]) {
      try {
        await $.command.register(c)
      } catch (error) {
        $.ui.log(`nebula-hub: /${c.name} not added: ${String(error)}`) // a clash must not stop the rest
      }
    }
    void $.ui.open({ id: PANE, title: PANE_TITLE })
    void refreshProjects($)
    void refreshGit($)
    return next(e)
  })

  on('command.run', { command: 'hub' }, async $ => {
    await update($, isBandHidden, () => false)
    await $.ui.open({ id: PANE, title: PANE_TITLE })
    return { text: 'Mission Control opened.' }
  })

  on('command.run', { command: 'nebula' }, async ($, e) => {
    const pick = CHOICES.find(c => c.id === e.args.trim().toLowerCase())
    if (pick === undefined) {
      const list = CHOICES.map(c => `${c.emoji} ${c.id}`).join('   ')
      return { text: `Themes: ${list}\nUse /nebula <name>, or pick one at the top of Mission Control.` }
    }
    await applyTheme($, pick.id)
    return { text: `${pick.emoji} ${pick.label} theme on.` }
  })

  on('command.run', { command: 'task' }, async ($, e) => {
    if (e.args.trim() === '') return { text: 'Usage: /task <what to do>' }
    await addTask($, e.args)
    return { text: 'Task added to Mission Control.' }
  })

  on('prompt.submit', async ($, e, next) => {
    await update($, stats, s => ({ ...s, prompts: s.prompts + 1 }))
    return next(e)
  })

  on('tool.call', async ($, e, next) => {
    const args = e as unknown as Record<string, unknown>
    const file = typeof args.file_path === 'string' ? args.file_path : typeof args.notebook_path === 'string' ? args.notebook_path : undefined
    const isWrite = (e.tool === 'Edit' || e.tool === 'Write' || e.tool === 'NotebookEdit') && file !== undefined
    await update($, stats, s => ({
      ...s,
      tools: s.tools + 1,
      edits: s.edits + (isWrite ? 1 : 0),
      files: isWrite ? [file, ...s.files.filter(f => f !== file)].slice(0, 8) : s.files,
    }))
    // Only the main conversation's task list: a subagent's own list must not replace it.
    if (args.agentId === undefined && (e.tool === 'TodoWrite' || e.tool.endsWith('__update_plan'))) {
      await update($, plan, p => nextPlan(p, args))
    }
    return next(e)
  })

  // Turn timing and the long-turn toast follow the main conversation only:
  // these events also fire for every subagent's own turns.
  let editsAtTurnStart = 0
  on('turn.start', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    const at = await $.clock.now()
    editsAtTurnStart = (await read($, stats)).edits
    await update($, stats, s => ({ ...s, turnStartedAt: at }))
    await update($, now, () => at)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId !== undefined) return next(e)
    const at = await $.clock.now()
    const s = await read($, stats)
    const sec = s.turnStartedAt > 0 ? Math.round((at - s.turnStartedAt) / 1000) : null
    await update($, stats, x => ({ ...x, lastTurnSec: sec ?? x.lastTurnSec }))
    await update($, now, () => at)
    if (sec !== null && sec >= LONG_TURN_SEC) {
      $.ui.toast(`✓ Claude finished, took ${fmtSeconds(sec)}`)
    }
    if (s.edits !== editsAtTurnStart) {
      // Only re-check git and the status file when this turn edited something.
      void refreshGit($)
      if (s.files.some(f => f.replace(/\\/g, '/').endsWith(statusFile))) void refreshProjects($)
    }
    return next(e)
  })

  // ── Backdrop: the look's moving scene, with a cursor glow on top ──
  on('ui.render', { component: 'Backdrop' }, async ($, e, next) => {
    // Only for this mod's own look; another mod's theme draws its own backdrop.
    if (e.props.plugin !== 'nebula-hub' || (e.surface !== 'desktop' && e.surface !== 'mobile')) {
      return next(e)
    }
    const t = THEMES[await read($, themeId)]
    if (t === undefined) {
      return next(e) // Default: Claude's own background
    }
    const { Svg, Shader } = $.ui.resolve(e)
    const [r, g, b] = t.glow
    return (
      <Shader module="./glow.ts" values={{ r, g, b }}>
        <Svg source={t.scene} alt={`${t.label} animated background`} />
      </Shader>
    )
  })

  // ── Band above the prompt ──
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || (await read($, isBandHidden))) {
      return next(e)
    }
    const s = await read($, stats)
    const t = await read($, now)
    const { Box, Button, Text } = $.ui.resolve(e)
    return (
      <Box gap="md" alignItems="center">
        <Text color="claude">✦</Text>
        <Text dimColor>
          {fmtDuration(t - s.startedAt)} · {s.prompts} prompts · {s.tools} tools
          {s.lastTurnSec !== null ? ` · last ${fmtSeconds(s.lastTurnSec)}` : ''}
        </Text>
        <Box flexGrow={1} />
        <Button key="band-hub" dimColor label="Mission Control" onPress={() => $.ui.open({ id: PANE, title: PANE_TITLE })} />
        <Button key="band-hide" dimColor label="Hide" onPress={() => update($, isBandHidden, () => true)} />
      </Box>
    )
  })

  // ── Right-click menu on selected text ──
  on('ui.render', { component: 'ContextMenu' }, ($, e, next) => {
    const selected = e.props.selection?.text?.trim()
    if (selected === undefined || selected === '') {
      return next(e)
    }
    const { Box, Button, Text } = $.ui.resolve(e)
    const quote = `${clip(selected, 4000).replace(/^/gm, '> ')}\n\n`
    const fill = (ask: string) => $.prompt.fill({ text: `${quote}${ask}` })
    return (
      <Box flexDirection="column">
        <Button key="nh-explain" onPress={() => fill('Explain this simply.')}>✦ Explain this <Text dimColor>Fills the prompt</Text></Button>
        <Button key="nh-fix" onPress={() => fill('Fix this. Find the cause first, then make the smallest correct change.')}>✦ Fix this <Text dimColor>Fills the prompt</Text></Button>
        <Button key="nh-task" onPress={() => addTask($, selected)}>✦ Turn into a task <Text dimColor>Adds to My tasks</Text></Button>
      </Box>
    )
  })

  // ── Mission Control pane ──
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const s = await read($, stats)
    const t = await read($, now)
    const id = await read($, themeId)
    const g = await read($, git)
    const rows = await read($, projects)
    const steps = await read($, plan)
    const mine = await read($, tasks)
    const isTerm = e.surface === 'terminal'
    const track = isTerm ? 'userMessageBackground' : 'promptBorder'
    const barH = isTerm ? 1 : 0.3
    const tile = { borderStyle: 'round', borderColor: 'promptBorder', padding: 'sm', gap: 'xs', flexDirection: 'column' } as const

    const header = (title: string, right?: JSX.Element) => (
      <Box flexDirection="row" alignItems="center">
        <Text weight="semibold">{title}</Text>
        <Box flexGrow={1} />
        {right}
      </Box>
    )
    const bar = (key: string, pct: number, color: string) => (
      <Box key={key} backgroundColor={track} height={barH} width="100%">
        <Box backgroundColor={color} height={barH} width={`${Math.max(2, Math.min(100, Math.round(pct)))}%`} />
      </Box>
    )
    const stat = (label: string, value: string, color: string) => (
      <Box {...tile} flexGrow={1} minWidth={10}>
        <Text size="caption" dimColor>{label}</Text>
        <Text size="title" weight="bold" color={color}>{value}</Text>
      </Box>
    )

    const doneSteps = steps.filter(x => x.status === 'completed').length
    const stepMark = (x: PlanItem) => (x.status === 'completed' ? '✓' : x.status === 'in_progress' ? '▸' : '○')

    return (
      <Box flexDirection="column" gap="md">
        <Box flexDirection="column" gap="xs">
          <Text size="heading" weight="semibold" color="claude">✦ Mission Control</Text>
          <Box flexDirection="row" flexWrap="wrap" gap="xs">
            {CHOICES.map(c => (
              <Button key={`theme-${c.id}`} variant={c.id === id ? 'primary' : 'secondary'} label={`${c.emoji} ${c.label}`}
                onPress={() => applyTheme($, c.id)} />
            ))}
          </Box>
        </Box>

        <Box flexDirection="row" flexWrap="wrap" gap="sm">
          {stat('SESSION', fmtDuration(t - s.startedAt), 'claude')}
          {stat('PROMPTS', String(s.prompts), 'suggestion')}
          {stat('TOOLS', String(s.tools), 'success')}
          {stat('LAST TURN', s.lastTurnSec === null ? '—' : fmtSeconds(s.lastTurnSec), 'warning')}
        </Box>

        <Box {...tile}>
          {header('⚡ Quick actions')}
          <Box flexDirection="row" flexWrap="wrap" gap="xs">
            {QUICK.map(q => <Button key={q.key} label={q.label} onPress={() => $.prompt.fill({ text: q.text })} />)}
          </Box>
        </Box>

        {steps.length > 0 && (
          <Box {...tile}>
            {header(`✅ Claude's checklist · ${doneSteps}/${steps.length}`,
              <Button key="plan-clear" dimColor label="Clear" onPress={() => update($, plan, () => [])} />)}
            {bar('plan-bar', (doneSteps / steps.length) * 100, 'success')}
            {steps.map((x, i) => (
              <Text key={`step-${i}`} size="footnote" dimColor={x.status === 'completed'}
                color={x.status === 'in_progress' ? 'claude' : undefined}>
                {stepMark(x)} {clip(x.content, 90)}
              </Text>
            ))}
          </Box>
        )}

        <Box {...tile}>
          {header(`📝 My tasks${mine.length > 0 ? ` · ${mine.filter(x => !x.isDone).length} open` : ''}`,
            mine.some(x => x.isDone)
              ? <Button key="tasks-clear" dimColor label="Clear done" onPress={() => setTasks($, l => l.filter(x => !x.isDone))} />
              : undefined)}
          {mine.length === 0 && <Text size="footnote" dimColor>Right-click selected text → “Turn into a task”, or type /task …</Text>}
          {mine.map(x => (
            <Box key={`task-${x.id}`} flexDirection="row" gap="xs" alignItems="center">
              <Button key={`tdone-${x.id}`} plain label={x.isDone ? '☑' : '☐'}
                onPress={() => setTasks($, l => l.map(y => (y.id === x.id ? { ...y, isDone: !y.isDone } : y)))} />
              <Box flexGrow={1} flexShrink={1}>
                <Text size="footnote" dimColor={x.isDone}>{x.text}</Text>
              </Box>
              <Button key={`tdo-${x.id}`} plain dimColor label="Do it"
                onPress={() => $.prompt.fill({ text: x.text })} />
            </Box>
          ))}
        </Box>

        {rows !== null && rows.length > 0 && (
          <Box {...tile}>
            {header(`📋 Projects · ${rows.filter(r => isBlocked(r.blocker)).length} waiting on you`,
              <Button key="proj-refresh" dimColor label="Refresh" onPress={() => refreshProjects($)} />)}
            {rows.map((r, i) => (
              <Box key={`proj-${i}`} flexDirection="column">
                <Text size="footnote" weight="medium">
                  <Text color={isBlocked(r.blocker) ? 'warning' : 'success'}>●</Text> {r.name}
                </Text>
                <Text size="caption" dimColor>{clip(isBlocked(r.blocker) ? `Waiting: ${r.blocker}` : `Next: ${r.next}`, 110)}</Text>
              </Box>
            ))}
            <Button key="proj-left" label="What's left?" onPress={() => $.prompt.fill({ text: `What's left on my projects? Check ${statusFile} against git.` })} />
          </Box>
        )}

        <Box {...tile}>
          {header(g?.kind === 'repo' ? `🌿 Git · ${g.repo}` : '🌿 Git',
            <Button key="git-refresh" dimColor label="Refresh" onPress={() => refreshGit($)} />)}
          {g === null && <Text size="footnote" dimColor>Checking…</Text>}
          {g?.kind === 'none' && <Text size="footnote" dimColor>{baseName(g.dir)} isn't a git repo. Edit a file inside one and it shows here.</Text>}
          {g?.kind === 'repo' && (
            <Box flexDirection="column" gap="xs">
              <Text size="footnote">
                ⎇ {g.branch}
                {g.ahead > 0 ? <Text color="success">  ↑{g.ahead} to push</Text> : ''}
                {g.behind > 0 ? <Text color="warning">  ↓{g.behind} to pull</Text> : ''}
              </Text>
              <Text size="footnote" dimColor>
                {g.staged + g.changed + g.untracked === 0
                  ? 'Clean, nothing to commit ✓'
                  : `${g.changed} changed · ${g.staged} staged · ${g.untracked} new`}
              </Text>
              {g.staged + g.changed + g.untracked > 0 && (
                <Box flexDirection="row" gap="xs">
                  <Button key="git-diff" label="Summarize diff" onPress={() => $.prompt.fill({ text: `Summarize the uncommitted changes in ${g.repo}.` })} />
                  <Button key="git-commit" label="Commit" onPress={() => $.prompt.fill({ text: `Commit the changes in ${g.repo} with a clear message.` })} />
                </Box>
              )}
            </Box>
          )}
        </Box>

        <Box {...tile}>
          {header('📁 Recent files')}
          {s.files.length === 0 && <Text size="footnote" dimColor>Files Claude edits show here. Click one to copy its path.</Text>}
          {s.files.map(f => (
            <Button key={`file-${f}`} plain dimColor label={baseName(f)}
              onPress={press => $.ui.copy({ text: f, surface: press.surface })} />
          ))}
        </Box>
      </Box>
    )
  })
}
