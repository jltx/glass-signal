export type OpenCallout = { id: string; label: string; text: string }

export type FileDiff = { filePath: string; unifiedHunks: string }

export type InlineDiffs = { files: FileDiff[]; hiddenLineCount: number; hiddenFileCount: number }

export type CallDiff = { callId: string; tool: string; diffs: InlineDiffs }

declare module 'claude-code' {
  interface PluginState {
    'glass-signal': {
      openCallouts: Shaped<OpenCallout[]>
      expandedFileKey: string | null
      callDiffs: Shaped<CallDiff[]>
      turnDiffCallIds: Shaped<string[]>
      isTurnDiffExpanded: boolean
    }
  }
}
