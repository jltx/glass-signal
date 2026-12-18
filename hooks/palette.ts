export type Swatch = { label: string; background: string; foreground: string }

export const FAILED_SWATCH: Swatch = { label: 'FAILED', background: '#a33c3c', foreground: '#ffffff' }

const READ: Swatch = { label: 'READ', background: '#123a5c', foreground: '#9fd0ff' }
const SHELL: Swatch = { label: 'SHELL', background: '#4a3510', foreground: '#f7cf7a' }
const EDIT: Swatch = { label: 'EDIT', background: '#173d26', foreground: '#8fe0a8' }
const AGENT: Swatch = { label: 'AGENT', background: '#2c2340', foreground: '#c6b4f5' }
const WEB: Swatch = { label: 'WEB', background: '#0f3d3a', foreground: '#7fe0d4' }
const MCP: Swatch = { label: 'MCP', background: '#33303d', foreground: '#d0cce0' }
const OTHER: Swatch = { label: 'TOOL', background: '#2a2d40', foreground: '#c4c8e6' }

export const TOOL_KINDS: readonly Swatch[] = [READ, SHELL, EDIT, AGENT, WEB, MCP, OTHER]

const KIND_BY_TOOL: Record<string, Swatch> = {
  Read: READ,
  Grep: READ,
  Glob: READ,
  LSP: READ,
  Bash: SHELL,
  PowerShell: SHELL,
  Monitor: SHELL,
  Edit: EDIT,
  Write: EDIT,
  NotebookEdit: EDIT,
  Agent: AGENT,
  Task: AGENT,
  SendMessage: AGENT,
  Skill: AGENT,
  Workflow: AGENT,
  WebFetch: WEB,
  WebSearch: WEB,
}

const BROWSER_TOOL = /browser|playwright|chrome/i

export function toolKind(tool: string): Swatch {
  const known = KIND_BY_TOOL[tool]
  if (known !== undefined) {
    return known
  }
  if (tool.startsWith('mcp__')) {
    return BROWSER_TOOL.test(tool) ? WEB : MCP
  }
  return OTHER
}

export function swatchByLabel(label: string): Swatch {
  return TOOL_KINDS.find(kind => kind.label === label) ?? OTHER
}

export type CalloutStyle = {
  tag: Swatch
  textColor: string
  borderColor: string
  fillColor: string
  isEmphasized: boolean
}

function tintedCallout(label: string, tagBackground: string, accent: string): CalloutStyle {
  return {
    tag: { label, background: tagBackground, foreground: accent },
    textColor: accent,
    borderColor: `${accent}55`,
    fillColor: `${tagBackground}33`,
    isEmphasized: false,
  }
}

export const CALLOUTS: Record<string, CalloutStyle> = {
  'bottom line': {
    tag: { label: 'BOTTOM LINE', background: '#ffffff', foreground: '#151a30' },
    textColor: '#ffffff',
    borderColor: '#ffffff55',
    fillColor: '#ffffff14',
    isEmphasized: true,
  },
  cause: tintedCallout('CAUSE', '#5a2414', '#ffb59a'),
  fix: tintedCallout('FIX', '#173d26', '#8fe0a8'),
  risk: tintedCallout('RISK', '#4a3510', '#f7cf7a'),
  'needs you': tintedCallout('NEEDS YOU', '#5a1a3a', '#ffa8cf'),
  verified: tintedCallout('VERIFIED', '#0f3d3a', '#7fe0d4'),
  'not verified': tintedCallout('NOT VERIFIED', '#3d2226', '#ff9f9f'),
  assumption: tintedCallout('ASSUMPTION', '#2c2340', '#c6b4f5'),
  todo: tintedCallout('TODO', '#123a5c', '#9fd0ff'),
}
