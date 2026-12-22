import type { ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

// Each look: palette seeds, a moving scene, message styling and the cursor glow color.
// Colors are built lazily (only the look in use), so switching costs one makeColors call.

type Hex = `#${string}`
type Anchors = { 'surface-0': Hex; 'text-primary': Hex } & Partial<
  Record<'surface-1' | 'surface-2' | 'surface-3' | 'text-secondary' | 'text-muted', Hex>
>
type Spec = {
  label: string
  emoji: string
  glow: [number, number, number]
  roles: Record<'accent' | 'danger' | 'success' | 'warning' | 'pro', string>
  light?: Anchors
  dark: Anchors
  scene: string
  userBubble: Hex
  userText: Hex
  edge: Hex
  mono?: boolean
}

const svg = (body: string, style: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice"><style>${style}</style>${body}</svg>`

const NEBULA_SCENE = svg(
  `<defs>
<radialGradient id="a"><stop offset="0" stop-color="#7c5cff" stop-opacity="0.55"/><stop offset="1" stop-color="#7c5cff" stop-opacity="0"/></radialGradient>
<radialGradient id="b"><stop offset="0" stop-color="#2fb8c4" stop-opacity="0.40"/><stop offset="1" stop-color="#2fb8c4" stop-opacity="0"/></radialGradient>
<radialGradient id="c"><stop offset="0" stop-color="#d46bd8" stop-opacity="0.38"/><stop offset="1" stop-color="#d46bd8" stop-opacity="0"/></radialGradient>
</defs>
<rect class="bg" width="1600" height="1000"/>
<g class="cloud">
<ellipse class="c1" cx="300" cy="180" rx="620" ry="360" fill="url(#a)"/>
<ellipse class="c2" cx="1350" cy="250" rx="560" ry="320" fill="url(#b)"/>
<ellipse class="c3" cx="1200" cy="880" rx="640" ry="340" fill="url(#c)"/>
</g>
<circle class="star" cx="140" cy="90" r="1.6"/><circle class="star s2" cx="1480" cy="120" r="1.3"/>
<circle class="star s3" cx="1520" cy="620" r="1.5"/><circle class="star s4" cx="90" cy="760" r="1.2"/>
<circle class="star s2" cx="260" cy="520" r="1.1"/><circle class="star s3" cx="1380" cy="900" r="1.2"/>`,
  `.bg { fill: #ebe8f6; }
.cloud { mix-blend-mode: multiply; opacity: 0.55; }
.star { fill: #ffffff; opacity: 0; }
@media (prefers-color-scheme: dark) {
  .bg { fill: #0d0a18; }
  .cloud { mix-blend-mode: screen; opacity: 1; }
  .star { opacity: 0.5; animation: tw 7s ease-in-out infinite; }
}
.c1 { animation: d1 60s ease-in-out infinite alternate; }
.c2 { animation: d2 75s ease-in-out infinite alternate; }
.c3 { animation: d3 90s ease-in-out infinite alternate; }
.s2 { animation-delay: 2s; } .s3 { animation-delay: 4s; } .s4 { animation-delay: 5.5s; }
@keyframes d1 { from { transform: translate(0px, 0px); } to { transform: translate(180px, 60px); } }
@keyframes d2 { from { transform: translate(0px, 0px); } to { transform: translate(-160px, -80px); } }
@keyframes d3 { from { transform: translate(0px, 0px); } to { transform: translate(120px, -110px); } }
@keyframes tw { 0% { opacity: 0.15; } 50% { opacity: 0.6; } 100% { opacity: 0.15; } }`,
)

const SUNSET_SCENE = svg(
  `<defs>
<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop class="k1" offset="0"/><stop class="k2" offset="0.55"/><stop class="k3" offset="1"/></linearGradient>
<radialGradient id="sun"><stop offset="0" stop-color="#ffd29a" stop-opacity="0.95"/><stop offset="0.45" stop-color="#ff9a6a" stop-opacity="0.55"/><stop offset="1" stop-color="#ff7a59" stop-opacity="0"/></radialGradient>
</defs>
<rect width="1600" height="1000" fill="url(#sky)"/>
<circle class="sun" cx="1250" cy="820" r="420" fill="url(#sun)"/>
<g class="haze">
<rect class="h1" x="-200" y="640" width="2000" height="26" rx="13"/>
<rect class="h2" x="-200" y="720" width="2000" height="18" rx="9"/>
<rect class="h3" x="-200" y="790" width="2000" height="12" rx="6"/>
</g>`,
  `.k1 { stop-color: #f8e6dc; } .k2 { stop-color: #f6d4c6; } .k3 { stop-color: #f3c0a8; }
.haze rect { fill: #ffffff; opacity: 0.35; }
@media (prefers-color-scheme: dark) {
  .k1 { stop-color: #140b14; } .k2 { stop-color: #2a1220; } .k3 { stop-color: #4a1f24; }
  .haze rect { fill: #ff9a6a; opacity: 0.10; }
  .sun { opacity: 0.75; }
}
.sun { animation: pulse 14s ease-in-out infinite alternate; transform-origin: 1250px 820px; }
.h1 { animation: drift 70s linear infinite alternate; }
.h2 { animation: drift 95s linear infinite alternate-reverse; }
.h3 { animation: drift 120s linear infinite alternate; }
@keyframes pulse { from { transform: scale(1); } to { transform: scale(1.06); } }
@keyframes drift { from { transform: translateX(-120px); } to { transform: translateX(120px); } }`,
)

const OCEAN_SCENE = svg(
  `<defs>
<linearGradient id="deep" x1="0" y1="0" x2="0" y2="1"><stop class="o1" offset="0"/><stop class="o2" offset="1"/></linearGradient>
</defs>
<rect width="1600" height="1000" fill="url(#deep)"/>
<g class="waves">
<path class="w1" d="M-400 700 Q -200 650 0 700 T 400 700 T 800 700 T 1200 700 T 1600 700 T 2000 700 V 1000 H -400 Z"/>
<path class="w2" d="M-400 780 Q -200 730 0 780 T 400 780 T 800 780 T 1200 780 T 1600 780 T 2000 780 V 1000 H -400 Z"/>
<path class="w3" d="M-400 860 Q -200 820 0 860 T 400 860 T 800 860 T 1200 860 T 1600 860 T 2000 860 V 1000 H -400 Z"/>
</g>
<circle class="light" cx="300" cy="160" r="380"/>`,
  `.o1 { stop-color: #eaf4f7; } .o2 { stop-color: #cfe5ec; }
.waves path { fill: #1ea5c9; }
.w1 { opacity: 0.10; } .w2 { opacity: 0.14; } .w3 { opacity: 0.18; }
.light { fill: #ffffff; opacity: 0.35; }
@media (prefers-color-scheme: dark) {
  .o1 { stop-color: #06101a; } .o2 { stop-color: #0a2230; }
  .waves path { fill: #2fc4e6; }
  .w1 { opacity: 0.07; } .w2 { opacity: 0.10; } .w3 { opacity: 0.14; }
  .light { fill: #2fc4e6; opacity: 0.06; }
}
.w1 { animation: sway 40s ease-in-out infinite alternate; }
.w2 { animation: sway 55s ease-in-out infinite alternate-reverse; }
.w3 { animation: sway 70s ease-in-out infinite alternate; }
@keyframes sway { from { transform: translateX(0px); } to { transform: translateX(400px); } }`,
)

const MATRIX_SCENE = svg(
  `<defs>
<pattern id="grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#22c55e" stroke-opacity="0.06" stroke-width="1"/></pattern>
<linearGradient id="rain" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#22c55e" stop-opacity="0"/><stop offset="1" stop-color="#4ade80" stop-opacity="0.45"/></linearGradient>
</defs>
<rect width="1600" height="1000" fill="#030805"/>
<rect width="1600" height="1000" fill="url(#grid)"/>
<g fill="url(#rain)">
<rect class="r r1" x="120" y="-300" width="2" height="260"/>
<rect class="r r2" x="380" y="-300" width="2" height="200"/>
<rect class="r r3" x="610" y="-300" width="2" height="300"/>
<rect class="r r4" x="930" y="-300" width="2" height="220"/>
<rect class="r r5" x="1180" y="-300" width="2" height="280"/>
<rect class="r r6" x="1460" y="-300" width="2" height="240"/>
</g>`,
  `.r { opacity: 0.8; animation: fall 18s linear infinite; }
.r2 { animation-duration: 23s; animation-delay: 4s; }
.r3 { animation-duration: 27s; animation-delay: 9s; }
.r4 { animation-duration: 21s; animation-delay: 2s; }
.r5 { animation-duration: 25s; animation-delay: 12s; }
.r6 { animation-duration: 19s; animation-delay: 7s; }
@keyframes fall { from { transform: translateY(0px); } to { transform: translateY(1600px); } }`,
)

export const THEMES: Record<string, Spec> = {
  nebula: {
    label: 'Nebula', emoji: '🌌', glow: [0.49, 0.36, 1.0],
    roles: { accent: '#7c5cff', danger: '#e0475b', success: '#2fb89a', warning: '#e0a23a', pro: '#d46bd8' },
    light: { 'surface-0': '#ebe8f6', 'surface-1': '#f2f0fa', 'surface-2': '#f9f8fd', 'text-primary': '#1d1833', 'text-secondary': '#423a63', 'text-muted': '#5a527b' },
    dark: { 'surface-0': '#0d0a18', 'surface-1': '#141024', 'surface-2': '#1a152e', 'surface-3': '#201a37', 'text-primary': '#ece8fb', 'text-secondary': '#c3bce0', 'text-muted': '#a098c4' },
    scene: NEBULA_SCENE, userBubble: '#6d4ff0', userText: '#ffffff', edge: '#7c5cff40',
  },
  sunset: {
    label: 'Sunset', emoji: '🌅', glow: [1.0, 0.55, 0.35],
    roles: { accent: '#f0643c', danger: '#d7263d', success: '#3c9d6b', warning: '#e8a23a', pro: '#b65fc9' },
    light: { 'surface-0': '#f6ebe4', 'surface-1': '#faf1eb', 'surface-2': '#fdf8f4', 'text-primary': '#2b1a16', 'text-secondary': '#5b3e35', 'text-muted': '#6f5248' },
    dark: { 'surface-0': '#1a0f14', 'surface-1': '#22141a', 'surface-2': '#2a1920', 'surface-3': '#301c24', 'text-primary': '#fbeee6', 'text-secondary': '#e3c9bd', 'text-muted': '#bfa093' },
    scene: SUNSET_SCENE, userBubble: '#c8492a', userText: '#ffffff', edge: '#f0643c40',
  },
  ocean: {
    label: 'Ocean', emoji: '🌊', glow: [0.18, 0.77, 0.9],
    roles: { accent: '#1ea5c9', danger: '#e05a5a', success: '#2fb37f', warning: '#e2a33b', pro: '#7d7fe0' },
    light: { 'surface-0': '#e4eff3', 'surface-1': '#ecf5f8', 'surface-2': '#f6fafc', 'text-primary': '#10232c', 'text-secondary': '#33505c', 'text-muted': '#4a6874' },
    dark: { 'surface-0': '#07121a', 'surface-1': '#0c1a24', 'surface-2': '#10212d', 'surface-3': '#142835', 'text-primary': '#e3f3f8', 'text-secondary': '#b5d3dd', 'text-muted': '#8fb2bf' },
    scene: OCEAN_SCENE, userBubble: '#137596', userText: '#ffffff', edge: '#1ea5c940',
  },
  matrix: {
    label: 'Matrix', emoji: '🟩', glow: [0.13, 0.77, 0.37],
    roles: { accent: '#22c55e', danger: '#ef4444', success: '#4ade80', warning: '#eab308', pro: '#38bdf8' },
    dark: { 'surface-0': '#030805', 'surface-1': '#07100a', 'surface-2': '#0b160e', 'surface-3': '#0f1c12', 'text-primary': '#d8f5df', 'text-secondary': '#a6dcb3', 'text-muted': '#82b892' },
    scene: MATRIX_SCENE, userBubble: '#14532d', userText: '#e8fbe9', edge: '#22c55e40', mono: true,
  },
}

export const THEME_IDS = Object.keys(THEMES)
export const DEFAULT_THEME = 'nebula'

const built = new Map<string, { look: ThemeSetArgs; plain: ThemeSetArgs; problem?: string }>()

// Builds (once) and returns the look for a theme id.
export const lookFor = (id: string) => {
  const cached = built.get(id)
  if (cached !== undefined) {
    return cached
  }
  const t = THEMES[id] ?? THEMES[DEFAULT_THEME]!
  const { theme, problems } = makeColors({
    label: t.label,
    roles: t.roles,
    ...(t.light !== undefined ? { light: { gray: { anchors: t.light } } } : { only: 'dark' }),
    dark: { gray: { anchors: t.dark } },
  })
  const bubble = { radius: 16, padding: 14 } as const
  const plain: ThemeSetArgs = { colors: theme, backdrop: { scene: id } }
  const look: ThemeSetArgs = {
    ...plain,
    style: {
      Text: { fontSize: 15, lineHeight: 24, ...(t.mono === true ? { fontFamily: ['mono'] } : {}) },
      Heading: { fontWeight: 'semibold', letterSpacing: 0.3 },
      UserMessage: {
        ...bubble,
        backgroundColor: t.userBubble,
        color: t.userText,
        shadow: { x: 0, y: 4, blur: 16, color: `${t.userBubble}55` as Hex },
      },
      AssistantMessage: { ...bubble, backgroundColor: 'surface-1', borderColor: t.edge, borderWidth: 1 },
      ToolUse: { backgroundColor: 'surface-2', radius: 10, paddingX: 10 },
    },
  }
  const entry = { look, plain, problem: problems.find(p => p.startsWith("Desktop won't paint")) }
  built.set(id, entry)
  return entry
}
