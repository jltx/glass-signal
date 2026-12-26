import type { FileDiff, InlineDiffs } from '../types'

const EDIT_TOOLS = new Set(['Edit', 'Write'])
const SHELL_TOOLS = new Set(['Bash', 'PowerShell'])
export const MAX_DIFF_LINES = 40
const MAX_LINE_LENGTH = 300

type PatchHunk = { oldStart: number; oldLines: number; newStart: number; newLines: number; lines: string[] }
type FilePatch = { filePath: string; hunks: PatchHunk[] }

function isPatchHunk(value: unknown): value is PatchHunk {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const hunk = value as Record<string, unknown>
  return (
    typeof hunk.oldStart === 'number' &&
    typeof hunk.oldLines === 'number' &&
    typeof hunk.newStart === 'number' &&
    typeof hunk.newLines === 'number' &&
    Array.isArray(hunk.lines) &&
    hunk.lines.every(line => typeof line === 'string')
  )
}

function filePatch(filePath: unknown, hunks: unknown): FilePatch | undefined {
  if (typeof filePath !== 'string' || !Array.isArray(hunks)) {
    return undefined
  }
  const validHunks = hunks.filter(isPatchHunk)
  return validHunks.length === 0 ? undefined : { filePath, hunks: validHunks }
}

// A new file's result has its content but no patch. It is split into budget-sized hunks
// so a long file is cut by the same line budget as any other patch.
function newFilePatch(filePath: string, content: string): FilePatch {
  const contentLines = content.replace(/\r?\n$/, '').split(/\r?\n/)
  const hunks: PatchHunk[] = []
  for (let start = 0; start < contentLines.length; start += MAX_DIFF_LINES) {
    const lines = contentLines.slice(start, start + MAX_DIFF_LINES).map(line => `+${line}`)
    hunks.push({ oldStart: 0, oldLines: 0, newStart: start + 1, newLines: lines.length, lines })
  }
  return { filePath, hunks }
}

// Shell results carry the working-tree changes a command made in `bashEditDiff`,
// which the desktop app folds into its "Changed N files" block.
function filePatchesOf(tool: string, output: unknown): { patches: FilePatch[]; unlistedFileCount: number } {
  const none = { patches: [], unlistedFileCount: 0 }
  if (typeof output !== 'object' || output === null) {
    return none
  }
  if (EDIT_TOOLS.has(tool)) {
    const result = output as { type?: unknown; filePath?: unknown; content?: unknown; structuredPatch?: unknown; staged?: unknown }
    if (result.staged === true) {
      return none
    }
    if (result.type === 'create' && typeof result.filePath === 'string' && typeof result.content === 'string') {
      return { patches: [newFilePatch(result.filePath, result.content)], unlistedFileCount: 0 }
    }
    const patch = filePatch(result.filePath, result.structuredPatch)
    return patch === undefined ? none : { patches: [patch], unlistedFileCount: 0 }
  }
  if (SHELL_TOOLS.has(tool)) {
    const shellDiff = (output as { bashEditDiff?: { files?: unknown; moreFiles?: unknown } }).bashEditDiff
    if (shellDiff === undefined || !Array.isArray(shellDiff.files)) {
      return none
    }
    const patches = shellDiff.files
      .map(file => filePatch((file as { filePath?: unknown })?.filePath, (file as { hunks?: unknown })?.hunks))
      .filter((patch): patch is FilePatch => patch !== undefined)
    const unlistedFileCount = typeof shellDiff.moreFiles === 'number' ? shellDiff.moreFiles : 0
    return { patches, unlistedFileCount }
  }
  return none
}

// A Code element refuses control characters other than tab, and one drawing holds
// at most 100,000 characters, which a single minified line can exceed.
function drawableLine(line: string): string {
  const printable = line.replace(/[\u0000-\u0008\u000a-\u001f\u007f-\u009f]/g, '')
  return printable.length > MAX_LINE_LENGTH ? `${printable.slice(0, MAX_LINE_LENGTH)}…` : printable
}

// Hunks are cut only at hunk boundaries: the diff renderer refuses a hunk cut mid-way.
export function inlineDiffsFor(tool: string, output: unknown): InlineDiffs | undefined {
  const { patches, unlistedFileCount } = filePatchesOf(tool, output)
  if (patches.length === 0) {
    return undefined
  }

  const files: FileDiff[] = []
  let shownLineCount = 0
  let hiddenLineCount = 0
  let hiddenFileCount = unlistedFileCount
  for (const patch of patches) {
    const shownHunks: string[] = []
    for (const hunk of patch.hunks) {
      const isFirstHunkShown = files.length === 0 && shownHunks.length === 0
      if (isFirstHunkShown || shownLineCount + hunk.lines.length <= MAX_DIFF_LINES) {
        shownHunks.push(
          [`@@ -${hunk.oldStart},${hunk.oldLines} +${hunk.newStart},${hunk.newLines} @@`, ...hunk.lines.map(drawableLine)].join('\n'),
        )
        shownLineCount += hunk.lines.length
      } else {
        hiddenLineCount += hunk.lines.length
      }
    }
    if (shownHunks.length > 0) {
      files.push({ filePath: patch.filePath, unifiedHunks: shownHunks.join('\n') })
    } else {
      hiddenFileCount += 1
    }
  }
  return { files, hiddenLineCount, hiddenFileCount }
}
