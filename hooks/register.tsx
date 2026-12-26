import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CallDiff, ToolCallRecord } from '../types'
import { inlineDiffsFor } from './diffs'
import { AURORA_SVG, colorProblems, LOOK, LOOK_WITHOUT_STYLE, SCENE_NAME } from './look'
import { CALLOUTS, FAILED_SWATCH, swatchByLabel, TOOL_KINDS, toolKind } from './palette'
import type { CalloutStyle } from './palette'

const TIMELINE_PANE = 'glass-signal-timeline'
const TIMELINE_TITLE = 'Session timeline'
const MAX_RECORDED_CALLS = 400
const TIMELINE_CELLS = 48
const FILES_SHOWN = 8

const MAX_STORED_DIFFS = 200
const MAX_GROUP_DIFF_CALLS = 6

const calls = atom({ plugin: 'glass-signal', key: 'calls' } as const, [], { shape: 'calls-1' })
// Desktop hands render hooks a tool's result as plain text, so each call's patch is
// kept here when it runs and looked up by call id when its row or group draws.
const callDiffs = atom({ plugin: 'glass-signal', key: 'callDiffs' } as const, [], { shape: 'call-diffs-1' })
const turnDiffCallIds = atom({ plugin: 'glass-signal', key: 'turnDiffCallIds' } as const, [], { shape: 'turn-diff-ids-1' })
const isTurnDiffExpanded = atom({ plugin: 'glass-signal', key: 'isTurnDiffExpanded' } as const, false)

const PERSON_PROMPT_ORIGINS = new Set(['composer', 'bridge', 'sdk'])
const MAX_TURN_DIFF_CALLS = 12
const APP_DRAWN_DIFF_TOOLS = new Set(['Edit', 'Write'])

type Elements = ReturnType<EngineInterface['ui']['resolve']>

const CELLS_PER_ROW = 16
const CELL_WIDTH = 14
const CELL_HEIGHT = 18
const CELL_GAP = 4
const FAILED_CELL_COLOR = '#ff6b6b'

function escapedForXml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

function timelineCellsSvg(recent: readonly ToolCallRecord[]): { source: string; width: number; height: number } {
  const rowCount = Math.ceil(recent.length / CELLS_PER_ROW)
  const width = Math.min(recent.length, CELLS_PER_ROW) * (CELL_WIDTH + CELL_GAP) - CELL_GAP
  const height = rowCount * (CELL_HEIGHT + CELL_GAP) - CELL_GAP
  const cells = recent.map((call, index) => {
    const x = (index % CELLS_PER_ROW) * (CELL_WIDTH + CELL_GAP)
    const y = Math.floor(index / CELLS_PER_ROW) * (CELL_HEIGHT + CELL_GAP)
    const color = call.hasFailed ? FAILED_CELL_COLOR : swatchByLabel(call.kind).foreground
    const opacity = call.isDone ? 1 : 0.35
    const status = call.hasFailed ? ' (failed)' : call.isDone ? '' : ' (running)'
    const tooltip = escapedForXml(`${call.tool}${call.filePath ? ` · ${call.filePath}` : ''}${status}`)
    return `<rect x="${x}" y="${y}" width="${CELL_WIDTH}" height="${CELL_HEIGHT}" rx="3" fill="${color}" fill-opacity="${opacity}"><title>${tooltip}</title></rect>`
  })
  return {
    source: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">${cells.join('')}</svg>`,
    width,
    height,
  }
}

function DiffCards({ ui, callDiffList, isShowingPaths }: { ui: Elements; callDiffList: readonly CallDiff[]; isShowingPaths: boolean }) {
  const { Box, Text, Code } = ui
  return (
    <Box flexDirection="column" gap="xs">
      {callDiffList.map(({ diffs }) => {
        const notShown = [
          diffs.hiddenLineCount > 0 ? `${diffs.hiddenLineCount} more changed lines` : undefined,
          diffs.hiddenFileCount > 0 ? `${diffs.hiddenFileCount} more files` : undefined,
        ].filter((part): part is string => part !== undefined)
        return (
          <Box flexDirection="column">
            {diffs.files.map(file => (
              <Box flexDirection="column">
                {isShowingPaths && (
                  <Text color="#c4c8e6" mono size="footnote" wrap="truncate-start">{file.filePath}</Text>
                )}
                <Code source={file.unifiedHunks} format="diff" path={file.filePath} />
              </Box>
            ))}
            {notShown.length > 0 && (
              <Text color="#9a9fc4" size="footnote">{`${notShown.join(' and ')} not shown`}</Text>
            )}
          </Box>
        )
      })}
    </Box>
  )
}

const CALLOUT_INSTRUCTION = `Callout labels: when a reply states one of the following, put it on its own line that starts with the bold label, exactly as written here:
**Bottom line:** the single most important sentence of a reply that reaches a conclusion; at most one, placed first.
**Cause:** the root cause of a problem.
**Fix:** what was changed.
**Risk:** what could break.
**Needs you:** a decision or action waiting on the user.
**Verified:** what was actually checked, and how.
**Not verified:** what was not checked.
**Assumption:** something taken as true without checking.
**TODO:** follow-up work.
One line per callout. Use a label only where it truly applies; ordinary prose stays unlabeled.`

const CALLOUT_LINE = /^\s*(?:[-*]\s+)?\*\*(bottom line|cause|fix|risk|needs you|verified|not verified|assumption|todo):\*\*\s*(.*)$/i
const FENCE_LINE = /^\s*(```|~~~)/

type ReplyPart = { kind: 'prose'; text: string } | { kind: 'callout'; style: CalloutStyle; text: string }

// A callout's line is drawn as colored text, which shows markdown marks as typed.
function withoutInlineMarkdown(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')
}

function splitIntoCallouts(replyText: string): ReplyPart[] {
  const parts: ReplyPart[] = []
  let proseLines: string[] = []
  let isInsideFence = false

  const flushProse = () => {
    const prose = proseLines.join('\n').trim()
    if (prose !== '') {
      parts.push({ kind: 'prose', text: prose })
    }
    proseLines = []
  }

  for (const line of replyText.split('\n')) {
    if (FENCE_LINE.test(line)) {
      isInsideFence = !isInsideFence
    }
    const callout = isInsideFence ? null : CALLOUT_LINE.exec(line)
    const labelWord = callout?.[1]?.toLowerCase()
    const style = labelWord === undefined ? undefined : CALLOUTS[labelWord]
    if (style !== undefined) {
      flushProse()
      parts.push({ kind: 'callout', style, text: callout?.[2] ?? '' })
    } else {
      proseLines.push(line)
    }
  }
  flushProse()
  return parts
}

function filePathOf(toolInput: unknown): string | undefined {
  if (typeof toolInput !== 'object' || toolInput === null) {
    return undefined
  }
  const candidate = (toolInput as { file_path?: unknown; notebook_path?: unknown })
  const path = candidate.file_path ?? candidate.notebook_path
  return typeof path === 'string' ? path : undefined
}

function senderLabel(origin: { kind: string }, senderName: string | undefined, taskStatus: string | undefined): string | undefined {
  switch (origin.kind) {
    case 'composer':
    case 'bridge':
    case 'sdk':
      return undefined
    case 'task-notification':
      return `TASK${senderName ? ` · ${senderName}` : ''}${taskStatus ? ` · ${taskStatus}` : ''}`
    case 'scheduled-trigger':
      return 'SCHEDULED'
    case 'peer':
      return `FROM SESSION${senderName ? ` · ${senderName}` : ''}`
    default:
      return `FROM${senderName ? ` ${senderName.toUpperCase()}` : ` ${origin.kind.toUpperCase()}`}`
  }
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const unpaintable = colorProblems.find(line => line.startsWith("Desktop won't paint"))
    if (unpaintable !== undefined) {
      $.ui.toast(unpaintable)
    }
    try {
      await $.theme.set(LOOK)
    } catch (error) {
      $.ui.log(`glass-signal: message styles refused, look set without them: ${String(error)}`)
      await $.theme.set(LOOK_WITHOUT_STYLE)
    }

    await $.command.register({ name: 'timeline', description: 'Show the session timeline pane' })
    void $.ui.open({ id: TIMELINE_PANE, title: TIMELINE_TITLE })

    return next(e)
  })

  on('command.run', { command: 'timeline' }, async $ => {
    await $.ui.open({ id: TIMELINE_PANE, title: TIMELINE_TITLE })
    return { text: 'Session timeline opened.' }
  })

  on('prompt.submit', async ($, e, next) => {
    if (PERSON_PROMPT_ORIGINS.has(e.origin.kind)) {
      await update($, turnDiffCallIds, () => [])
      await update($, isTurnDiffExpanded, () => false)
    }
    return next(e)
  })

  on('prompt.compose', async ($, e, next) => {
    const composed = await next(e)
    return {
      sections: [...composed.sections, { id: 'glass-signal:callouts', text: CALLOUT_INSTRUCTION, scope: 'session' }],
    }
  })

  on('tool.call', async ($, e, next) => {
    const record: ToolCallRecord = {
      id: e.tool_use_id,
      tool: e.tool,
      kind: toolKind(e.tool).label,
      hasFailed: false,
      isDone: false,
      filePath: filePathOf(e),
    }
    await update($, calls, list => [...list, record].slice(-MAX_RECORDED_CALLS))

    const ran = await next(e)
    const hasFailed = ran.deny !== undefined || ran.isError === true
    await update($, calls, list =>
      list.map(call => (call.id === record.id ? { ...call, isDone: true, hasFailed } : call)),
    )
    const diffs = hasFailed ? undefined : inlineDiffsFor(e.tool, ran.result)
    if (diffs !== undefined) {
      const callDiff: CallDiff = { callId: e.tool_use_id, tool: e.tool, diffs }
      await update($, callDiffs, list => [...list, callDiff].slice(-MAX_STORED_DIFFS))
      await update($, turnDiffCallIds, ids => [...ids, e.tool_use_id])
    }
    return ran
  }).catch(($, e, next) => next(e))

  on('ui.render', { component: 'Backdrop' }, ($, e, next) => {
    if ((e.surface !== 'desktop' && e.surface !== 'mobile') || e.props.scene !== SCENE_NAME) {
      return next(e)
    }
    const { Svg } = $.ui.resolve(e)
    return <Svg source={AURORA_SVG} alt="Violet, teal and blue light with fainter rose, cyan and amber" />
  })

  on('ui.render', { component: 'ToolUse' }, async ($, e, next) => {
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const row = await next(e)
    const swatch = e.props.isErrored ? FAILED_SWATCH : toolKind(e.props.tool)
    const badge = (
      <Text backgroundColor={swatch.background} color={swatch.foreground} mono size="footnote" weight="semibold">
        {` ${swatch.label} `}
      </Text>
    )

    if (e.props.isErrored) {
      return (
        <Box flexDirection="column" borderStyle="round" borderColor="#d05050" backgroundColor="#3a1517" paddingX={1}>
          {badge}
          {row}
        </Box>
      )
    }
    const badgedRow = (
      <Box flexDirection="row" gap="sm" alignItems="flex-start">
        {badge}
        <Box flexGrow={1}>{row}</Box>
      </Box>
    )
    // The app draws its own diff when an Edit or Write row is opened.
    if (APP_DRAWN_DIFF_TOOLS.has(e.props.tool)) {
      return badgedRow
    }
    const storedDiff = (await read($, callDiffs)).find(callDiff => callDiff.callId === e.props.tool_use_id)
    if (storedDiff === undefined) {
      return badgedRow
    }
    return (
      <Box flexDirection="column" gap="xs" backgroundColor="#141a2e" borderStyle="round" borderColor="#2a3150" paddingX={1}>
        {badgedRow}
        <DiffCards ui={ui} callDiffList={[storedDiff]} isShowingPaths />
      </Box>
    )
  })

  // The desktop app ignores a request to unfold a group, so the group's line is kept
  // and the diffs of the calls folded into it are drawn underneath.
  on('ui.render', { component: 'ToolGroup' }, async ($, e, next) => {
    const groupLine = await next(e)
    const callIds = new Set(e.props.calls.map(call => call.tool_use_id).filter(id => id !== undefined))
    const groupDiffs = (await read($, callDiffs)).filter(callDiff => callIds.has(callDiff.callId))
    if (groupDiffs.length === 0) {
      return groupLine
    }
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const hiddenCallCount = Math.max(0, groupDiffs.length - MAX_GROUP_DIFF_CALLS)
    return (
      <Box flexDirection="column" gap="xs">
        {groupLine}
        <Box flexDirection="column" gap="xs" backgroundColor="#141a2e" borderStyle="round" borderColor="#2a3150" paddingX={1}>
          <DiffCards ui={ui} callDiffList={groupDiffs.slice(-MAX_GROUP_DIFF_CALLS)} isShowingPaths />
          {hiddenCallCount > 0 && (
            <Text color="#9a9fc4" size="footnote">{`${hiddenCallCount} earlier changes in this group not shown`}</Text>
          )}
        </Box>
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey || e.props.isWorking) {
      return next(e)
    }
    const idsThisTurn = new Set(await read($, turnDiffCallIds))
    const turnDiffs = (await read($, callDiffs)).filter(callDiff => idsThisTurn.has(callDiff.callId))
    if (turnDiffs.length === 0) {
      return next(e)
    }
    const ui = $.ui.resolve(e)
    const { Box, Button, Text } = ui
    const isExpanded = await read($, isTurnDiffExpanded)
    const changedFileCount = new Set(turnDiffs.flatMap(({ diffs }) => diffs.files.map(file => file.filePath))).size
    const hasUncountedFiles = turnDiffs.some(({ diffs }) => diffs.hiddenFileCount > 0)
    const fileCountLabel = hasUncountedFiles
      ? `${changedFileCount}+ files`
      : `${changedFileCount} ${changedFileCount === 1 ? 'file' : 'files'}`
    const hiddenCallCount = Math.max(0, turnDiffs.length - MAX_TURN_DIFF_CALLS)
    return (
      <Box flexDirection="column" gap="xs" backgroundColor="#141a2e" borderStyle="round" borderColor="#2a3150" paddingX={1}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="center">
          <Text color="#c4c8e6" size="footnote" weight="semibold">
            {`Changes this turn · ${fileCountLabel}`}
          </Text>
          <Button
            key="toggle-turn-diff"
            label={isExpanded ? 'Hide' : 'Show'}
            onPress={() => update($, isTurnDiffExpanded, wasExpanded => !wasExpanded)}
          />
        </Box>
        {isExpanded && <DiffCards ui={ui} callDiffList={turnDiffs.slice(-MAX_TURN_DIFF_CALLS)} isShowingPaths />}
        {isExpanded && hiddenCallCount > 0 && (
          <Text color="#9a9fc4" size="footnote">{`${hiddenCallCount} earlier changes this turn not shown`}</Text>
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'UserMessage' }, async ($, e, next) => {
    const label = senderLabel(e.props.origin, e.props.from?.name, e.props.task?.status)
    if (label === undefined) {
      return next(e)
    }
    const { Box, Text } = $.ui.resolve(e)
    const row = await next(e)
    return (
      <Box flexDirection="column" borderStyle="round" borderColor="#7c66d9" backgroundColor="#231d36" paddingX={1}>
        <Text color="#c6b4f5" mono size="footnote" weight="semibold">{label}</Text>
        {row}
      </Box>
    )
  })

  on('ui.render', { component: 'AssistantMessage' }, ($, e, next) => {
    if (e.props.isSummary) {
      return next(e)
    }
    const parts = splitIntoCallouts(e.props.text)
    if (!parts.some(part => part.kind === 'callout')) {
      return next(e)
    }
    const { Box, Text, Markdown } = $.ui.resolve(e)
    return (
      <Box flexDirection="column" gap="sm">
        {parts.map(part =>
          part.kind === 'prose' ? (
            <Markdown text={part.text} />
          ) : (
            <Box
              flexDirection="row"
              gap="sm"
              alignItems="flex-start"
              borderStyle="round"
              borderColor={part.style.borderColor}
              backgroundColor={part.style.fillColor}
              paddingX={1}
            >
              <Text backgroundColor={part.style.tag.background} color={part.style.tag.foreground} mono size="footnote" weight="semibold">
                {` ${part.style.tag.label} `}
              </Text>
              <Box flexGrow={1}>
                <Text color={part.style.textColor} weight={part.style.isEmphasized ? 'semibold' : 'regular'}>
                  {withoutInlineMarkdown(part.text)}
                </Text>
              </Box>
            </Box>
          ),
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'Pane', requestId: TIMELINE_PANE }, async ($, e) => {
    const { Box, Text } = $.ui.resolve(e)
    const recorded = await read($, calls)

    if (recorded.length === 0) {
      return <Text dimColor>No tool calls yet.</Text>
    }

    const recent = recorded.slice(-TIMELINE_CELLS)
    const failureCount = recorded.filter(call => call.hasFailed).length
    const countsByKind = TOOL_KINDS.map(kind => ({
      kind,
      count: recorded.filter(call => call.kind === kind.label).length,
    })).filter(entry => entry.count > 0)
    const touchedFiles = [...new Set(recorded.map(call => call.filePath).filter((path): path is string => path !== undefined))]
      .slice(-FILES_SHOWN)
      .reverse()

    let cells
    if (e.surface === 'desktop' || e.surface === 'mobile') {
      const { Svg } = $.ui.resolve(e)
      const cellsSvg = timelineCellsSvg(recent)
      cells = (
        <Svg
          source={cellsSvg.source}
          width={cellsSvg.width}
          height={cellsSvg.height}
          isInteractive
          alt={`The last ${recent.length} tool calls as colored cells, oldest first`}
        />
      )
    } else {
      cells = (
        <Box flexDirection="row" flexWrap="wrap">
          {recent.map(call => {
            const swatch = call.hasFailed ? FAILED_SWATCH : swatchByLabel(call.kind)
            return <Text backgroundColor={call.isDone ? swatch.foreground : swatch.background}>{' '}</Text>
          })}
        </Box>
      )
    }
    return (
      <Box flexDirection="column" gap="md" backgroundColor="#151733f2" borderStyle="round" borderColor="#ffffff26" padding={1}>
        <Text color="#9a9fc4" size="footnote">{`Last ${recent.length} of ${recorded.length} tool calls`}</Text>
        {cells}
        <Box flexDirection="row" flexWrap="wrap" gap="sm">
          {countsByKind.map(({ kind, count }) => (
            <Text backgroundColor={kind.background} color={kind.foreground} mono size="footnote">{` ${kind.label} ${count} `}</Text>
          ))}
          {failureCount > 0 && (
            <Text backgroundColor={FAILED_SWATCH.background} color={FAILED_SWATCH.foreground} mono size="footnote">{` FAILED ${failureCount} `}</Text>
          )}
        </Box>
        {touchedFiles.length > 0 && (
          <Box flexDirection="column" gap="xs">
            <Text color="#9a9fc4" size="footnote">Files touched</Text>
            {touchedFiles.map(path => (
              <Text color="#d8dcf0" mono size="footnote" wrap="truncate-start">{path}</Text>
            ))}
          </Box>
        )}
      </Box>
    )
  })
}
