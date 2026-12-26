export type ToolCallRecord = {
  id: string
  tool: string
  kind: string
  hasFailed: boolean
  isDone: boolean
  filePath?: string
}

export type FileDiff = { filePath: string; unifiedHunks: string }

export type InlineDiffs = { files: FileDiff[]; hiddenLineCount: number; hiddenFileCount: number }

export type CallDiff = { callId: string; tool: string; diffs: InlineDiffs }

declare module 'claude-code' {
  interface PluginState {
    'glass-signal': {
      calls: Shaped<ToolCallRecord[]>
      callDiffs: Shaped<CallDiff[]>
      turnDiffCallIds: Shaped<string[]>
      isTurnDiffExpanded: boolean
    }
  }
}
