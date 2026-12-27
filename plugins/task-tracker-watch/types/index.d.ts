export type WatchState = {
  /** no-token: the Task tracker token is not set up on this computer. */
  kind: 'unknown' | 'watching' | 'idle' | 'no-token' | 'offline'
  seenAt: string | null
}

/** One task in Claude's queue (GET /v1/tech-tasks/claude-queue). */
export type QueueTask = {
  code: string
  title: string
  priority: string
  revisionRound: number
}

/** Claude's queue: the task it works on now and the ones waiting, in the order it takes them. */
export type QueueState = {
  /** null until the first read (or a server without the queue). */
  working: QueueTask[] | null
  next: QueueTask[]
  /** A reorder is being saved. */
  isSaving: boolean
}

/** This chat's work in the Work tracker (GET /v1/tech-tasks/work/session/<id>). */
export type ChatWork = {
  code: string
  /** The Task tracker task it is for; null: the person's own work. */
  taskCode: string | null
  status: 'ongoing' | 'waiting' | 'testing' | 'live'
  prs: number
  needsInput: boolean
}

declare module 'claude-code' {
  interface PluginState {
    'task-tracker-watch': {
      watch: Shaped<WatchState>
      queue: Shaped<QueueState>
      pressedAt: number
      /** null: this chat has no work (yet). */
      work: Shaped<ChatWork | null>
      /** This chat's key; the button shows only where it equals the stored home key. */
      chatKey: string | null
      /** The latest home key on this computer ($.store), copied here for drawing. */
      homeKey: string | null
      /** The setup prompt was pasted here: its first watch makes this chat the home. */
      isClaiming: boolean
    }
  }
}
