import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { CallDiff, OpenCallout } from '../types'
import { inlineDiffsFor } from './diffs'
import { AURORA_SVG, colorProblems, LOOK, LOOK_WITHOUT_STYLE, SCENE_NAME } from './look'
import { CALLOUTS, FAILED_SWATCH, toolKind } from './palette'
import type { CalloutStyle } from './palette'

const OVERVIEW_PANE = 'glass-signal-overview'
const OVERVIEW_TITLE = 'Session overview'
const ATTENTION_LABELS = ['NEEDS YOU', 'TODO', 'RISK', 'NOT VERIFIED']
const MAX_OPEN_CALLOUTS = 100
const MAX_PATCHES_PER_FILE = 6

const MAX_STORED_DIFFS = 200
const MAX_GROUP_DIFF_CALLS = 6

const openCallouts = atom({ plugin: 'glass-signal', key: 'openCallouts' } as const, [], { shape: 'open-callouts-1' })
const expandedFileKey = atom({ plugin: 'glass-signal', key: 'expandedFileKey' } as const, null)
// Desktop hands render hooks a tool's result as plain text, so each call's patch is
// kept here when it runs and looked up by call id when its row or group draws.
const callDiffs = atom({ plugin: 'glass-signal', key: 'callDiffs' } as const, [], { shape: 'call-diffs-1' })
const turnDiffCallIds = atom({ plugin: 'glass-signal', key: 'turnDiffCallIds' } as const, [], { shape: 'turn-diff-ids-1' })
const isTurnDiffExpanded = atom({ plugin: 'glass-signal', key: 'isTurnDiffExpanded' } as const, false)

const PERSON_PROMPT_ORIGINS = new Set(['composer', 'bridge', 'sdk'])
const MAX_TURN_DIFF_CALLS = 12
const APP_DRAWN_DIFF_TOOLS = new Set(['Edit', 'Write'])

type Elements = ReturnType<EngineInterface['ui']['resolve']>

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

function attentionCalloutsIn(replyText: string, turnId: string): OpenCallout[] {
  return splitIntoCallouts(replyText).flatMap((part, partIndex) =>
    part.kind === 'callout' && ATTENTION_LABELS.includes(part.style.tag.label)
      ? [{ id: `${turnId}-${partIndex}`, label: part.style.tag.label, text: withoutInlineMarkdown(part.text) }]
      : [],
  )
}

function byAttentionThenNewest(callouts: readonly OpenCallout[]): OpenCallout[] {
  return [...callouts]
    .reverse()
    .sort((left, right) => ATTENTION_LABELS.indexOf(left.label) - ATTENTION_LABELS.indexOf(right.label))
}

type ChangedFile = { fileKey: string; filePath: string; patches: string[]; mayHaveHiddenLines: boolean }

function changedFilesNewestFirst(callDiffList: readonly CallDiff[]): ChangedFile[] {
  const fileByKey = new Map<string, ChangedFile>()
  for (const { diffs } of callDiffList) {
    for (const { filePath, unifiedHunks } of diffs.files) {
      // Edits report the path as Claude typed it, shell diffs with backslashes on Windows.
      const fileKey = filePath.replace(/\\/g, '/')
      const earlier = fileByKey.get(fileKey)
      fileByKey.delete(fileKey)
      fileByKey.set(fileKey, {
        fileKey,
        filePath,
        patches: [...(earlier?.patches ?? []), unifiedHunks],
        mayHaveHiddenLines: earlier?.mayHaveHiddenLines === true || diffs.hiddenLineCount > 0,
      })
    }
  }
  return [...fileByKey.values()].reverse()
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

    await $.command.register({ name: 'overview', description: 'Show open callouts and the files changed this session' })
    void $.ui.open({ id: OVERVIEW_PANE, title: OVERVIEW_TITLE })

    return next(e)
  })

  on('command.run', { command: 'overview' }, async $ => {
    await $.ui.open({ id: OVERVIEW_PANE, title: OVERVIEW_TITLE })
    return { text: 'Session overview opened.' }
  })

  on('turn.complete', async ($, e, next) => {
    if (e.agentId === undefined) {
      const raised = attentionCalloutsIn(e.answer, e.turnId)
      if (raised.length > 0) {
        await update($, openCallouts, open => {
          const isAlreadyOpen = (callout: OpenCallout) =>
            open.some(other => other.label === callout.label && other.text === callout.text)
          return [...open, ...raised.filter(callout => !isAlreadyOpen(callout))].slice(-MAX_OPEN_CALLOUTS)
        }, { lasts: 'transcript' })
      }
    }
    return next(e)
  }).catch(($, e, next) => next(e))

  on('prompt.submit', async ($, e, next) => {
    if (PERSON_PROMPT_ORIGINS.has(e.origin.kind)) {
      await update($, turnDiffCallIds, () => [])
      await update($, isTurnDiffExpanded, () => false)
      await update($, openCallouts, () => [], { lasts: 'transcript' })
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
    const ran = await next(e)
    const hasFailed = ran.deny !== undefined || ran.isError === true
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

  on('ui.render', { component: 'Pane', requestId: OVERVIEW_PANE }, async ($, e) => {
    const { Box, Button, Code, Text } = $.ui.resolve(e)
    const callouts = byAttentionThenNewest(await read($, openCallouts))
    const storedDiffs = await read($, callDiffs)
    const changedFiles = changedFilesNewestFirst(storedDiffs)
    const expandedKey = await read($, expandedFileKey)
    const hasUnlistedFiles =
      storedDiffs.length === MAX_STORED_DIFFS || storedDiffs.some(({ diffs }) => diffs.hiddenFileCount > 0)

    return (
      <Box flexDirection="column" gap="md" backgroundColor="#151733f2" borderStyle="round" borderColor="#ffffff26" padding={1}>
        <Box flexDirection="column" gap="sm">
          <Text color="#c4c8e6" size="footnote" weight="semibold">{`Needs attention · ${callouts.length}`}</Text>
          {callouts.length === 0 && <Text color="#9a9fc4" size="footnote">Nothing open.</Text>}
          {callouts.map(callout => {
            const style = CALLOUTS[callout.label.toLowerCase()]
            return (
              <Box flexDirection="column" borderStyle="round" borderColor={style?.borderColor} backgroundColor={style?.fillColor} paddingX={1}>
                <Box flexDirection="row" justifyContent="space-between" alignItems="center">
                  <Text backgroundColor={style?.tag.background} color={style?.tag.foreground} mono size="footnote" weight="semibold">
                    {` ${callout.label} `}
                  </Text>
                  <Button
                    key={`dismiss-${callout.id}`}
                    label="Dismiss"
                    onPress={() => update($, openCallouts, open => open.filter(other => other.id !== callout.id), { lasts: 'transcript' })}
                  />
                </Box>
                <Text color={style?.textColor}>{callout.text}</Text>
              </Box>
            )
          })}
        </Box>
        <Box flexDirection="column" gap="sm">
          <Text color="#c4c8e6" size="footnote" weight="semibold">{`Changed files · ${changedFiles.length}${hasUnlistedFiles ? '+' : ''}`}</Text>
          {changedFiles.length === 0 && <Text color="#9a9fc4" size="footnote">No files changed yet.</Text>}
          {changedFiles.map(({ fileKey, filePath, patches, mayHaveHiddenLines }) => {
            const isExpanded = expandedKey === fileKey
            const earlierPatchCount = Math.max(0, patches.length - MAX_PATCHES_PER_FILE)
            return (
              <Box flexDirection="column" gap="xs">
                <Box flexDirection="row" justifyContent="space-between" alignItems="center" gap="sm">
                  <Box flexGrow={1} flexShrink={1}>
                    <Text color="#d8dcf0" mono size="footnote" wrap="truncate-start">{filePath}</Text>
                  </Box>
                  <Button
                    key={`toggle-${fileKey}`}
                    label={isExpanded ? 'Hide' : 'Show'}
                    onPress={() => update($, expandedFileKey, openKey => (openKey === fileKey ? null : fileKey))}
                  />
                </Box>
                {isExpanded && earlierPatchCount > 0 && (
                  <Text color="#9a9fc4" size="footnote">{`${earlierPatchCount} earlier patches not shown`}</Text>
                )}
                {isExpanded && patches.slice(-MAX_PATCHES_PER_FILE).map(patch => <Code source={patch} format="diff" path={filePath} />)}
                {isExpanded && mayHaveHiddenLines && (
                  <Text color="#9a9fc4" size="footnote">Long patches are cut short here.</Text>
                )}
              </Box>
            )
          })}
          {hasUnlistedFiles && <Text color="#9a9fc4" size="footnote">Some files from older or very large changes are not listed.</Text>}
        </Box>
      </Box>
    )
  })
}
