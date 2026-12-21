export type WatchState = {
  /** no-token: the Task tracker token is not set up on this computer. */
  kind: 'unknown' | 'watching' | 'idle' | 'no-token' | 'offline'
  seenAt: string | null
}

declare module 'claude-code' {
  interface PluginState {
    'task-tracker-watch': {
      watch: Shaped<WatchState>
      pressedAt: number
      /** This chat's key; the button shows only where it equals the stored home key. */
      chatKey: string | null
      /** The latest home key on this computer ($.store), copied here for drawing. */
      homeKey: string | null
      /** The setup prompt was pasted here: its first watch makes this chat the home. */
      isClaiming: boolean
    }
  }
}
