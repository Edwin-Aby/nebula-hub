# ✦ Nebula Hub

**A better-looking, more productive Claude Code.** Four hand-made themes with slow animated backgrounds and a cursor glow, plus a **Mission Control** pane that keeps what matters one click away: quick prompts, Claude's live checklist, your own tasks, project status and git.

Built as a Claude Code mod (function hooks). Runs fully on your machine: no network calls, no telemetry, no API keys.

![The four Nebula Hub themes in dark and light mode](assets/themes.png)

<sub>The real background art of each theme, rendered from the mod's own SVG scenes and shown at rest. In the app they drift slowly, with your messages and Mission Control on top.</sub>

---

## Install

In a Claude Code terminal session:

```
/plugin install nebula-hub --marketplace Edwin-Aby/nebula-hub
```

Answer `y` to add the marketplace, then press Enter for the user scope. It's active right away and in every session after.

From a shell instead:

```
claude plugin install nebula-hub --marketplace Edwin-Aby/nebula-hub
```

**Claude desktop app:** click **+** next to the prompt box → **Plugins** → **Add marketplace** → `Edwin-Aby/nebula-hub` → **Add plugin**. (A plugin installed from a terminal at user scope also loads in the desktop app's Code tab.)

---

## What you get

### 🎨 Themes
| | Theme | Feel |
|---|---|---|
| ✨ | **Default** | Claude's own look: turns the mod's styling off |
| 🌌 | **Nebula** | Violet and teal aurora drifting over a night sky; lavender paper by day |
| 🌅 | **Sunset** | Warm dusk gradient with a slowly breathing sun |
| 🌊 | **Ocean** | Deep teal water with gentle layered waves |
| 🟩 | **Matrix** | Green-on-black grid with soft falling light (dark only) |

Each theme has its own palette (light and dark), message bubbles and background. Pick one at the top of Mission Control or with `/nebula <name>`. Your choice is remembered.

**Cursor glow:** a soft light follows your mouse across the background, and a click sends out one gentle ring. It is skipped automatically when your system asks for reduced motion.

### 🛰️ Mission Control pane
Opens beside the chat on start (or with `/hub`):

- **At the top**: the current step, agents at work, chat fullness and plan limits with reset times. Meters turn amber at 75% and red at 90%, and a forecast appears when your average pace would use up a limit before it resets
- **Quick actions**: Review · Explain · What's left · Test · Polish · Commit note
- **Projects**: reads your status file; the ones waiting on you come first, each with a **Continue** button
- **My tasks**: your own to-dos, kept across sessions. Tick, clear, or press **Do it** to hand one to Claude
- **Git**: branch and changes for the repo you last edited, with **Summarize diff** and **Commit**
- **Recent files**: files Claude edited; click to copy the path

My tasks, Git and Recent files stay hidden until they have something to show.

### More
- **Small strip** above the message box: session time and a Hub button. It shares a line with other mods' strips
- **Right-click any selected text** → Explain this · Fix this · Turn into a task
- **Long-turn alert**: a toast when Claude finishes a turn that took a minute or more

> **No button sends a message by itself.** Each one fills the prompt box so you can edit it and press Enter.

---

## Commands
| Command | Does |
|---|---|
| `/hub` | Open Mission Control (and bring back a hidden strip) |
| `/hub hide` | Hide the strip |
| `/nebula [name]` | Switch theme: `default`, `nebula`, `sunset`, `ocean`, `matrix`. No name lists them |
| `/task <text>` | Add a task to My tasks |

---

## Settings
| Option | Default | What it is |
|---|---|---|
| `statusFile` | `PROJECT_STATUS.md` | Markdown file, relative to the session folder, that feeds the Projects tile |

Change it in the plugin's config menu, or in `~/.claude/settings.json`:

```json
"pluginConfigs": {
  "nebula-hub@nebula-hub": { "options": { "statusFile": "docs/STATUS.md" } }
}
```

The Projects tile reads the table under a `## Active` heading. Columns: project, state, next step, blocker. A blocker of `None` (or empty) shows green; anything else shows amber as "waiting on you":

```markdown
## Active

| Project | State | Next step | Blocker |
|---|---|---|---|
| Website | Deployed | Add a contact form | None |
| Mobile app | Beta | Ship to testers | Waiting for store review |
```

No status file? The tile simply stays hidden.

---

## Performance
Built to stay out of your way:
- **One timer**, once a minute. Nothing polls.
- **Git and the status file** are read only at start, when you press Refresh, or after a turn that edited files (git calls time out after 5 s).
- **Theme colors** are built only for the theme in use.
- **The glow** is computed at a quarter of the resolution and stretched smoothly: about 4 ms a frame on a weak GPU, 30 fps.

## Where it works
| Surface | Themes and background | Mission Control, band, commands |
|---|---|---|
| Claude desktop app | ✅ | ✅ |
| Claude mobile app | ✅ | ✅ |
| Terminal and IDE extensions | — (no theme drawing there) | ✅ |

Your accessibility settings always win: a larger or accessibility font, higher contrast and reduced motion are respected.

## Privacy
Everything runs locally. The mod reads your status file and runs `git status` in your own folders; it stores your theme choice and My tasks in Claude Code's local plugin store. Nothing is sent anywhere.

## Uninstall
```
/plugin uninstall nebula-hub
```

---

## Develop
```powershell
git clone https://github.com/Edwin-Aby/nebula-hub
cd nebula-hub
claude --plugin-dir .            # run it from the folder; edits hot-reload
claude plugin validate .
claude plugin test .
npx -p typescript@5.6 tsc -p tsconfig.json
```

| File | Role |
|---|---|
| `hooks/register.tsx` | Hooks: pane, band, right-click menu, commands, tracking |
| `hooks/themes.ts` | The four looks: palettes, animated SVG scenes, bubble styles |
| `hooks/glow.ts` | The cursor-glow GPU shader |
| `hooks/data.ts` | Pure parsers (status table, git status, checklist) |
| `hooks/make-colors.js` | Palette builder from Claude Code's plugin-authoring kit |
| `tests/` | Tests for the parsers, the pane and the right-click menu |

Issues and pull requests are welcome.

## License
[MIT](LICENSE) © 2026 Edwin Aby
