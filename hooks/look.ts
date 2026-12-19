import type { ThemeSetArgs } from 'claude-code'

import { makeColors } from './make-colors.js'

export const SCENE_NAME = 'aurora'

export const { theme: colors, problems: colorProblems } = makeColors({
  label: 'Glass signal',
  only: 'dark',
  roles: { accent: '#6c8cff', danger: '#ff6b6b', success: '#4fd6a0', warning: '#f2b84b', pro: '#b48cff' },
  dark: {
    gray: {
      anchors: {
        'surface-0': '#0f1024',
        'surface-1': '#151733',
        'surface-2': '#1b1e3f',
        'surface-3': '#22264a',
        'text-primary': '#ffffff',
        'text-secondary': '#c4c8e6',
        'text-muted': '#9a9fc4',
      },
    },
  },
})

const BASE_LOOK = {
  colors,
  backdrop: { scene: SCENE_NAME, glass: { blur: 20, tint: '#10132a', opacity: 0.55 } },
} as const satisfies ThemeSetArgs

export const LOOK_WITHOUT_STYLE: ThemeSetArgs = BASE_LOOK

// Body text sits a step below white so headings, bold and callouts stand out.
const BODY_TEXT = '#b9bdd6'

export const LOOK: ThemeSetArgs = {
  ...BASE_LOOK,
  style: {
    Text: { color: BODY_TEXT },
    Heading: { color: '#ffffff', fontWeight: 'semibold' },
    UserMessage: {
      color: '#ffffff',
      backgroundColor: '#5548d9',
      fill: { gradient: { stops: ['#6a4cf0', '#2f6fd0'], angle: 90 } },
      radius: [18, 18, 4, 18],
      paddingX: 14,
      paddingY: 10,
      shadow: { y: 6, blur: 18, color: '#00000059' },
    },
    AssistantMessage: {
      backgroundColor: '#151a30eb',
      borderColor: '#ffffff2e',
      borderWidth: 1,
      radius: [18, 18, 18, 4],
      padding: 14,
      shadow: { y: 4, blur: 14, color: '#00000040' },
    },
    ToolUse: {
      color: '#d8dcf0',
      backgroundColor: '#1b2036eb',
      radius: 10,
      paddingX: 10,
    },
  },
}

// Radial gradients instead of blur filters: far cheaper to animate.
export const AURORA_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1600 1000" preserveAspectRatio="xMidYMid slice">
<defs>
<radialGradient id="violet"><stop offset="0" stop-color="#7b5cff" stop-opacity="0.75"/><stop offset="1" stop-color="#7b5cff" stop-opacity="0"/></radialGradient>
<radialGradient id="teal"><stop offset="0" stop-color="#1d9e8a" stop-opacity="0.7"/><stop offset="1" stop-color="#1d9e8a" stop-opacity="0"/></radialGradient>
<radialGradient id="blue"><stop offset="0" stop-color="#2f6fd0" stop-opacity="0.7"/><stop offset="1" stop-color="#2f6fd0" stop-opacity="0"/></radialGradient>
<radialGradient id="rose"><stop offset="0" stop-color="#c0458a" stop-opacity="0.55"/><stop offset="1" stop-color="#c0458a" stop-opacity="0"/></radialGradient>
<radialGradient id="cyan"><stop offset="0" stop-color="#2a9fc9" stop-opacity="0.55"/><stop offset="1" stop-color="#2a9fc9" stop-opacity="0"/></radialGradient>
<radialGradient id="amber"><stop offset="0" stop-color="#c7803a" stop-opacity="0.4"/><stop offset="1" stop-color="#c7803a" stop-opacity="0"/></radialGradient>
</defs>
<style>
.violet { animation: driftA 60s ease-in-out infinite, breathe 70s ease-in-out infinite; }
.teal { animation: driftB 75s ease-in-out infinite, breathe 90s ease-in-out -45s infinite; }
.blue { animation: driftC 65s ease-in-out infinite; }
.rose { animation: driftD 55s ease-in-out infinite, visit 90s ease-in-out infinite; }
.cyan { animation: driftE 70s ease-in-out infinite, visit 90s ease-in-out -30s infinite; }
.amber { animation: driftF 60s ease-in-out infinite, visit 90s ease-in-out -60s infinite; }
@keyframes driftA { 0%, 100% { transform: translate(0px, 0px); } 25% { transform: translate(420px, 180px); } 50% { transform: translate(650px, -60px); } 75% { transform: translate(220px, 320px); } }
@keyframes driftB { 0%, 100% { transform: translate(0px, 0px); } 30% { transform: translate(-480px, -220px); } 60% { transform: translate(-700px, 120px); } 80% { transform: translate(-250px, -330px); } }
@keyframes driftC { 0%, 100% { transform: translate(0px, 0px); } 30% { transform: translate(-450px, 300px); } 55% { transform: translate(260px, 420px); } 80% { transform: translate(400px, 100px); } }
@keyframes driftD { 0%, 100% { transform: translate(0px, 0px); } 35% { transform: translate(-520px, 260px); } 70% { transform: translate(-180px, 520px); } }
@keyframes driftE { 0%, 100% { transform: translate(0px, 0px); } 35% { transform: translate(560px, -240px); } 70% { transform: translate(820px, 160px); } }
@keyframes driftF { 0%, 100% { transform: translate(0px, 0px); } 35% { transform: translate(380px, -380px); } 70% { transform: translate(-260px, -220px); } }
@keyframes breathe { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }
@keyframes visit { 0%, 10%, 70%, 100% { opacity: 0; } 30%, 50% { opacity: 1; } }
</style>
<rect width="1600" height="1000" fill="#0d0c22"/>
<circle class="violet" cx="300" cy="250" r="620" fill="url(#violet)"/>
<circle class="teal" cx="1300" cy="700" r="680" fill="url(#teal)"/>
<circle class="blue" cx="900" cy="150" r="520" fill="url(#blue)"/>
<circle class="rose" cx="1250" cy="200" r="440" fill="url(#rose)"/>
<circle class="cyan" cx="250" cy="800" r="480" fill="url(#cyan)"/>
<circle class="amber" cx="500" cy="850" r="420" fill="url(#amber)"/>
</svg>`
