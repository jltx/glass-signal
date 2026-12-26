import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

const SURFACES = ['terminal', 'desktop', 'vscode', 'mobile'] as const

function standInForEngineRow(on: Parameters<TestBody>[1]) {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>engine row</Text>
  })
}

test('a tool row gets its kind badge and keeps the engine row', async ($, on) => {
  standInForEngineRow(on)
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      plugin: 'glass-signal',
      component: 'ToolUse',
      requestId: 'call-1',
      surface,
      props: { tool_use_id: 'call-1', tool: 'Bash', input: { command: 'ls' }, isRunning: false, isErrored: false, isInterrupted: false },
    })
    expect((await ui.find({ type: 'Text', text: /SHELL/ }))?.text).toBe(' SHELL ')
    expect(await ui.find({ type: 'Text', text: /engine row/ })).toBeDefined()
    await ui.unmount()
  }
})

test('a failed tool row is badged FAILED', async ($, on) => {
  standInForEngineRow(on)
  const ui = await $.ui.mount({
    plugin: 'glass-signal',
    component: 'ToolUse',
    requestId: 'call-2',
    surface: 'desktop',
    props: { tool_use_id: 'call-2', tool: 'Read', input: {}, isRunning: false, isErrored: true, isInterrupted: false },
  })
  expect(await ui.find({ type: 'Text', text: /FAILED/ })).toBeDefined()
  await ui.unmount()
})

test('labeled lines in a reply become callouts, code fences are left alone', async ($, on) => {
  standInForEngineRow(on)
  const text = [
    'Found it.',
    '**Cause:** the cookie domain is localhost.',
    '```',
    '**Fix:** not a callout inside a fence',
    '```',
    '- **Needs you:** pick a staging domain.',
  ].join('\n')
  const ui = await $.ui.mount({
    plugin: 'glass-signal',
    component: 'AssistantMessage',
    requestId: 'reply-1',
    surface: 'desktop',
    props: { text, isFirstOfReply: true },
  })
  expect(await ui.find({ type: 'Text', text: /CAUSE/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /NEEDS YOU/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /^ FIX $/ })).toBeUndefined()
  await ui.unmount()
})

test('a callout line takes its label color, and bottom line is the brightest', async ($, on) => {
  standInForEngineRow(on)
  const text = [
    '**Bottom line:** the cookie is scoped to `localhost`.',
    '**Risk:** other **deploys** may break.',
  ].join('\n')
  const ui = await $.ui.mount({
    plugin: 'glass-signal',
    component: 'AssistantMessage',
    requestId: 'reply-2',
    surface: 'desktop',
    props: { text, isFirstOfReply: true },
  })
  expect(await ui.find({ type: 'Text', text: /BOTTOM LINE/ })).toBeDefined()
  const bottomLine = await ui.find({ type: 'Text', text: /cookie is scoped/ })
  expect(bottomLine?.text).toBe('the cookie is scoped to localhost.')
  expect(bottomLine?.props.color).toBe('#ffffff')
  expect(bottomLine?.props.weight).toBe('semibold')
  const risk = await ui.find({ type: 'Text', text: /may break/ })
  expect(risk?.text).toBe('other deploys may break.')
  expect(risk?.props.color).toBe('#f7cf7a')
  await ui.unmount()
})

test('a reply with no labels is drawn by the engine', async ($, on) => {
  standInForEngineRow(on)
  const ui = await $.ui.mount({
    plugin: 'glass-signal',
    component: 'AssistantMessage',
    requestId: 'reply-2',
    surface: 'desktop',
    props: { text: 'Plain answer.', isFirstOfReply: true },
  })
  expect(await ui.find({ type: 'Text', text: /engine row/ })).toBeDefined()
  await ui.unmount()
})

// Desktop hands render hooks a tool's result as plain text: the patch can only
// come from the call itself, so each test runs the call first, as the engine would.
type EngineStandIn = Parameters<TestBody>[1]

function answerToolCallsWith(on: EngineStandIn, resultFor: (tool: string) => unknown, seenCallIds: string[]) {
  on('tool.call', (_, e) => {
    seenCallIds.push(e.tool_use_id)
    return { result: resultFor(e.tool) }
  })
}

function patchHunk(lineCount: number, start: number) {
  const lines = Array.from({ length: lineCount }, (_, line) => (line % 2 === 0 ? `-old ${line}` : `+new ${line}`))
  const removedCount = lines.filter(line => line.startsWith('-')).length
  return { oldStart: start, oldLines: removedCount, newStart: start, newLines: lines.length - removedCount, lines }
}

function editResult(lineCountPerHunk: number, hunkCount: number) {
  return {
    filePath: '/src/app.ts',
    structuredPatch: Array.from({ length: hunkCount }, (_, index) => patchHunk(lineCountPerHunk, index * 100 + 1)),
  }
}

function desktopRow(callId: string, tool: string) {
  return {
    plugin: 'glass-signal',
    component: 'ToolUse',
    requestId: callId,
    surface: 'desktop',
    props: { tool_use_id: callId, tool, input: {}, isRunning: false, isErrored: false, isInterrupted: false, output: 'The file was updated.' },
  } as const
}

test('an edit row leaves its diff to the app, which draws its own', async ($, on) => {
  standInForEngineRow(on)
  const callIds: string[] = []
  answerToolCallsWith(on, () => editResult(4, 1), callIds)
  await $.tool.call({ tool: 'Edit', file_path: '/src/app.ts', old_string: 'a', new_string: 'b' })

  const ui = await $.ui.mount(desktopRow(callIds[0] ?? '', 'Edit'))
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  expect(await ui.find({ type: 'Text', text: /EDIT/ })).toBeDefined()
  await ui.unmount()
})

test('a long shell patch shows whole hunks up to the budget and counts the rest', async ($, on) => {
  standInForEngineRow(on)
  const callIds: string[] = []
  answerToolCallsWith(
    on,
    () => ({ stdout: '', bashEditDiff: { files: [{ filePath: '/src/app.ts', hunks: [1, 101, 201].map(start => patchHunk(30, start)) }], moreFiles: 0 } }),
    callIds,
  )
  await $.tool.call({ tool: 'Bash', command: 'sed -i s/a/b/ app.ts' })

  const ui = await $.ui.mount(desktopRow(callIds[0] ?? '', 'Bash'))
  const code = await ui.find({ type: 'Code' })
  expect(code?.props.format).toBe('diff')
  expect(String(code?.props.source)).not.toContain('@@ -101,')
  expect((await ui.find({ type: 'Text', text: /more changed lines/ }))?.text).toBe('60 more changed lines not shown')
  await ui.unmount()
})

test('a row whose call left no patch shows no diff', async ($, on) => {
  standInForEngineRow(on)
  const ui = await $.ui.mount(desktopRow('never-ran', 'Edit'))
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  await ui.unmount()
})

test('a shell command that changed files draws a diff per file', async ($, on) => {
  standInForEngineRow(on)
  const callIds: string[] = []
  answerToolCallsWith(
    on,
    () => ({
      stdout: '',
      bashEditDiff: {
        files: [
          { filePath: '/src/a.ts', hunks: [patchHunk(2, 1)] },
          { filePath: '/src/b.ts', hunks: [patchHunk(2, 1)] },
        ],
        moreFiles: 1,
      },
    }),
    callIds,
  )
  await $.tool.call({ tool: 'Bash', command: "sed -i 's/old/new/' a.ts b.ts c.ts" })

  const ui = await $.ui.mount(desktopRow(callIds[0] ?? '', 'Bash'))
  expect(await ui.find({ type: 'Text', text: /\/src\/a\.ts/ })).toBeDefined()
  expect(await ui.find({ type: 'Text', text: /\/src\/b\.ts/ })).toBeDefined()
  expect((await ui.find({ type: 'Code' }))?.props.format).toBe('diff')
  expect((await ui.find({ type: 'Text', text: /more files/ }))?.text).toBe('1 more files not shown')
  await ui.unmount()
})

test('a shell command that changed nothing keeps the plain row', async ($, on) => {
  standInForEngineRow(on)
  const callIds: string[] = []
  answerToolCallsWith(on, () => ({ stdout: 'a.ts' }), callIds)
  await $.tool.call({ tool: 'Bash', command: 'ls' })

  const ui = await $.ui.mount(desktopRow(callIds[0] ?? '', 'Bash'))
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  await ui.unmount()
})

test('a folded group keeps its line and draws its calls\' diffs under it', async ($, on) => {
  const callIds: string[] = []
  answerToolCallsWith(on, tool => (tool === 'Edit' ? editResult(2, 1) : { stdout: 'x' }), callIds)
  let isExpandedSeenBeneath: boolean | undefined
  on('ui.render', ($, e) => {
    isExpandedSeenBeneath = (e.props as { isExpanded?: boolean }).isExpanded
    const { Text } = $.ui.resolve(e)
    return <Text>Edited app.ts, read 1 file</Text>
  })
  await $.tool.call({ tool: 'Read', file_path: '/src/app.ts' })
  await $.tool.call({ tool: 'Edit', file_path: '/src/app.ts', old_string: 'a', new_string: 'b' })

  const groupCall = (tool: string, id: string | undefined) => ({
    tool_use_id: id,
    tool,
    input: {},
    isRunning: false,
    isErrored: false,
    isInterrupted: false,
    output: 'plain text',
  })
  const ui = await $.ui.mount({
    plugin: 'glass-signal',
    component: 'ToolGroup',
    requestId: 'group-1',
    surface: 'desktop',
    props: { calls: [groupCall('Read', callIds[0]), groupCall('Edit', callIds[1])], isActive: false, isExpanded: false },
  })
  expect(isExpandedSeenBeneath).toBe(false)
  expect(await ui.find({ type: 'Text', text: /Edited app\.ts/ })).toBeDefined()
  expect((await ui.find({ type: 'Code' }))?.props.format).toBe('diff')
  expect(await ui.find({ type: 'Text', text: /\/src\/app\.ts/ })).toBeDefined()
  await ui.unmount()
})

test('a folded group with no patches is left as the app drew it', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>Read 2 files</Text>
  })
  const ui = await $.ui.mount({
    plugin: 'glass-signal',
    component: 'ToolGroup',
    requestId: 'group-2',
    surface: 'desktop',
    props: { calls: [], isActive: false, isExpanded: false },
  })
  expect(await ui.find({ type: 'Text', text: /Read 2 files/ })).toBeDefined()
  expect(await ui.find({ type: 'Code' })).toBeUndefined()
  await ui.unmount()
})

const BAND = {
  plugin: 'glass-signal',
  component: 'AbovePrompt',
  requestId: 'band',
  surface: 'desktop',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 20, bodyColumns: 80, scroll: { offset: 0, bodyRows: 19 }, view: {} },
} as const

test('the band above the prompt shows this turn\'s changes once the turn is done', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>nothing from the app</Text>
  })
  const callIds: string[] = []
  answerToolCallsWith(on, tool => (tool === 'Edit' ? editResult(2, 1) : { stdout: '' }), callIds)
  await $.tool.call({ tool: 'Edit', file_path: '/src/app.ts', old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Read', file_path: '/src/app.ts' })

  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /Changes this turn/ }))?.text).toBe('Changes this turn · 1 file')
  await ui.unmount()

  const whileWorking = await $.ui.mount({ ...BAND, props: { ...BAND.props, isWorking: true } })
  expect(await whileWorking.find({ type: 'Text', text: /Changes this turn/ })).toBeUndefined()
  await whileWorking.unmount()
})

test('the band starts collapsed, toggles its patches, and collapses again on the next prompt', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>nothing from the app</Text>
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  answerToolCallsWith(on, () => editResult(2, 1), [])
  const editFile = () => $.tool.call({ tool: 'Edit', file_path: '/src/app.ts', old_string: 'a', new_string: 'b' })
  await editFile()

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Code' })).toBeUndefined()
    await ui.press({ key: 'toggle-turn-diff' })
    expect((await ui.find({ type: 'Code' }))?.props.format).toBe('diff')
    await ui.press({ key: 'toggle-turn-diff' })
    expect(await ui.find({ type: 'Code' })).toBeUndefined()
    await ui.unmount()
  }

  const expandedBand = await $.ui.mount(BAND)
  await expandedBand.press({ key: 'toggle-turn-diff' })
  await expandedBand.unmount()
  await $.prompt.submit({ text: 'next request', origin: { kind: 'composer' }, wait: false })
  await editFile()

  const nextTurnBand = await $.ui.mount(BAND)
  expect(await nextTurnBand.find({ type: 'Text', text: /Changes this turn/ })).toBeDefined()
  expect(await nextTurnBand.find({ type: 'Code' })).toBeUndefined()
  await nextTurnBand.unmount()
})

test('the band marks its file count as a minimum when some changed files were left out', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>nothing from the app</Text>
  })
  answerToolCallsWith(
    on,
    () => ({ stdout: '', bashEditDiff: { files: [{ filePath: '/src/app.ts', hunks: [patchHunk(2, 1)] }], moreFiles: 9 } }),
    [],
  )
  await $.tool.call({ tool: 'Bash', command: 'format-everything' })

  const ui = await $.ui.mount(BAND)
  expect((await ui.find({ type: 'Text', text: /Changes this turn/ }))?.text).toBe('Changes this turn · 1+ files')
  await ui.unmount()
})

test('the band is empty when the turn changed nothing', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>nothing from the app</Text>
  })
  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /Changes this turn/ })).toBeUndefined()
  await ui.unmount()
})

test('a new prompt from the person clears the band', async ($, on) => {
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    return <Text>nothing from the app</Text>
  })
  on('prompt.submit', (_, e) => ({ text: e.text }))
  const callIds: string[] = []
  answerToolCallsWith(on, () => editResult(2, 1), callIds)
  await $.tool.call({ tool: 'Edit', file_path: '/src/app.ts', old_string: 'a', new_string: 'b' })
  await $.prompt.submit({ text: 'next request', origin: { kind: 'composer' }, wait: false })

  const ui = await $.ui.mount(BAND)
  expect(await ui.find({ type: 'Text', text: /Changes this turn/ })).toBeUndefined()
  await ui.unmount()
})

const OVERVIEW = {
  plugin: 'glass-signal',
  component: 'Pane',
  requestId: 'glass-signal-overview',
  surface: 'desktop',
  props: { title: 'Session overview', isFocused: false, bodyColumns: 40, placement: 'dock', scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

function finishedTurn(turnId: string, answer: string, agentId?: string) {
  return { answer, turnId, durationMs: 1, isAborted: false, reason: 'answer', ...(agentId === undefined ? {} : { agentId }) } as const
}

test('the overview keeps attention callouts from final replies until Dismiss is pressed', async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const lastsOfEachWrite: unknown[] = []
  on('state.set', { plugin: 'glass-signal', key: 'openCallouts' }, (_, e, next) => {
    lastsOfEachWrite.push(e.lasts)
    return next(e)
  })
  const reply = '**Fix:** changed it.\n**TODO:** update the docs.\n**Needs you:** pick `main` or `dev`.'
  await $.turn.complete(finishedTurn('turn-1', reply))
  await $.turn.complete(finishedTurn('turn-2', '**TODO:** update the docs.'))
  await $.turn.complete(finishedTurn('turn-3', '**Risk:** only a subagent said this.', 'agent-1'))

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...OVERVIEW, surface })
    expect((await ui.find({ type: 'Text', text: /Needs attention/ }))?.text).toBe('Needs attention · 2')
    expect(await ui.find({ type: 'Text', text: /pick main or dev/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /changed it/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /subagent/ })).toBeUndefined()
    await ui.unmount()
  }

  const ui = await $.ui.mount(OVERVIEW)
  await ui.press({ key: 'dismiss-turn-1-1' })
  expect((await ui.find({ type: 'Text', text: /Needs attention/ }))?.text).toBe('Needs attention · 1')
  expect(await ui.find({ type: 'Text', text: /update the docs/ })).toBeUndefined()
  expect(lastsOfEachWrite.length).toBeGreaterThan(0)
  expect(lastsOfEachWrite.every(lasts => lasts === 'transcript')).toBe(true)
  await ui.unmount()
})

test('the overview lists each changed file once and opens it to its patches', async ($, on) => {
  answerToolCallsWith(on, () => editResult(2, 1), [])
  await $.tool.call({ tool: 'Edit', file_path: '/src/app.ts', old_string: 'a', new_string: 'b' })
  await $.tool.call({ tool: 'Edit', file_path: '/src/app.ts', old_string: 'b', new_string: 'c' })

  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...OVERVIEW, surface })
    expect((await ui.find({ type: 'Text', text: /Changed files/ }))?.text).toBe('Changed files · 1')
    expect(await ui.find({ type: 'Code' })).toBeUndefined()
    await ui.press({ key: 'toggle-/src/app.ts' })
    expect((await ui.findAll({ type: 'Code' })).length).toBe(2)
    await ui.press({ key: 'toggle-/src/app.ts' })
    expect(await ui.find({ type: 'Code' })).toBeUndefined()
    await ui.unmount()
  }
})

test('a newly written file is listed, with a long one cut to the line budget', async ($, on) => {
  const content = Array.from({ length: 100 }, (_, line) => `line ${line}`).join('\n')
  answerToolCallsWith(on, () => ({ type: 'create', filePath: '/src/new.ts', content, structuredPatch: [], originalFile: null }), [])
  await $.tool.call({ tool: 'Write', file_path: '/src/new.ts', content })

  const ui = await $.ui.mount(OVERVIEW)
  await ui.press({ key: 'toggle-/src/new.ts' })
  const patchLines = String((await ui.find({ type: 'Code' }))?.props.source).split('\n')
  expect(patchLines[0]).toBe('@@ -0,0 +1,40 @@')
  expect(patchLines.length).toBe(41)
  expect(await ui.find({ type: 'Text', text: /cut short/ })).toBeDefined()
  await ui.unmount()
})

test('a file reported with either slash direction is listed once', async ($, on) => {
  const reportedPaths = ['C:/src/app.ts', 'C:\\src\\app.ts']
  answerToolCallsWith(on, () => ({ ...editResult(2, 1), filePath: reportedPaths.shift() }), [])
  const editFile = () => $.tool.call({ tool: 'Edit', file_path: 'C:/src/app.ts', old_string: 'a', new_string: 'b' })
  await editFile()
  await editFile()

  const ui = await $.ui.mount(OVERVIEW)
  expect((await ui.find({ type: 'Text', text: /Changed files/ }))?.text).toBe('Changed files · 1')
  await ui.press({ key: 'toggle-C:/src/app.ts' })
  expect((await ui.findAll({ type: 'Code' })).length).toBe(2)
  await ui.unmount()
})

test('control characters and very long lines in a file still draw', async ($, on) => {
  const content = `\u001b[31mred\f\rend\n${'x'.repeat(200_000)}\n`
  answerToolCallsWith(on, () => ({ type: 'create', filePath: '/src/odd.txt', content, structuredPatch: [], originalFile: null }), [])
  await $.tool.call({ tool: 'Write', file_path: '/src/odd.txt', content })

  const ui = await $.ui.mount(OVERVIEW)
  await ui.press({ key: 'toggle-/src/odd.txt' })
  const source = String((await ui.find({ type: 'Code' }))?.props.source)
  expect(source).toContain('+[31mredend')
  expect(source.length).toBeLessThan(400)
  await ui.unmount()
})

test('a write held for review is not listed as changed', async ($, on) => {
  answerToolCallsWith(on, () => ({ type: 'create', filePath: '/src/held.ts', content: 'x', structuredPatch: [], originalFile: null, staged: true }), [])
  await $.tool.call({ tool: 'Write', file_path: '/src/held.ts', content: 'x' })

  const ui = await $.ui.mount(OVERVIEW)
  expect((await ui.find({ type: 'Text', text: /Changed files/ }))?.text).toBe('Changed files · 0')
  await ui.unmount()
})

test('a new prompt from the person clears the callouts, a task notification does not', async ($, on) => {
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('prompt.submit', (_, e) => ({ text: e.text }))
  const attentionHeading = async () => {
    const ui = await $.ui.mount(OVERVIEW)
    const heading = (await ui.find({ type: 'Text', text: /Needs attention/ }))?.text
    await ui.unmount()
    return heading
  }
  await $.turn.complete(finishedTurn('turn-1', '**Needs you:** pick a branch.'))
  await $.prompt.submit({ text: 'task finished', origin: { kind: 'task-notification' }, wait: false })
  expect(await attentionHeading()).toBe('Needs attention · 1')
  await $.prompt.submit({ text: 'use main', origin: { kind: 'composer' }, wait: false })
  expect(await attentionHeading()).toBe('Needs attention · 0')
})
