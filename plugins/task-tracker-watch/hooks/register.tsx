// Vastranand Task tracker: the "Watch my tasks" button (owner, 21 Dec 2026), and this
// chat's work in the Work tracker (./work.ts; reported from every chat, its line shown only here
// in the home chat: other chats stay quiet, owner, 27 Dec 2026).
//
// The button shows in ONE chat only: the one where the person set up their Claude with the
// Task tracker's setup prompt (its "start watching now" step makes it the home chat). Every
// other chat shows nothing. In the home chat, one line sits above the prompt: "Watching
// your tasks" while Core's token API GET /v1/tech-tasks/me says "watching", else "Not
// watching your tasks" with the button, which sends "watch my tasks" to this chat (the
// "## Tech tasks" block in ~/.claude/CLAUDE.md says what that does).
//
// Claude's queue (owner, 22 Dec 2026): Claude works one task at a time. The line also shows
// what it works on now and how many wait; "Queue" opens a pane with the whole queue, where
// ▲ / ▼ / "First" reorder it (PUT /v1/tech-tasks/claude-queue). Claude takes the first one
// next, after the task it is on. The queue is Core's, so every chat and the panel see one order.
//
// Home: the first chat whose Claude starts the watch (a Bash / Monitor call that runs the
// snippet's loop over ?claude=ready&watch=1) becomes it, unless a home exists; a chat where the setup prompt
// is pasted again takes it over at its watch. The chat keeps its key with its transcript,
// so the button comes back when the chat is reopened. The token is read from
// $VASTRA_TT_TOKEN or ~/.config/vastranand/tt_token (or the older tt-token) and sent only
// to the tracker's API; it is never shown.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { QueueState, QueueTask, WatchState } from '../types'
import { API, chatStarted, readWork, registerWork, reminderFor, tokenOf, toolRan, workLine } from './work'

const SETUP_START = 'Please set up my Claude for the Vastranand Task tracker'
const WATCH_MARK = 'claude=ready&watch=1'
const WATCH_TEXT = 'watch my tasks'
const HOME_STORE_KEY = 'homeKey'
const CHECK_EVERY_MS = 30_000
const PRESS_HOLD_MS = 150_000
const QUEUE_PANE = 'claude-queue'
const QUEUE_TITLE = "Claude's queue"

type Row = { code?: string; title?: string; priority?: string; revision_round?: number }
const toTask = (row: Row): QueueTask => ({
  code: String(row.code ?? ''),
  title: String(row.title ?? ''),
  priority: String(row.priority ?? ''),
  revisionRound: Number(row.revision_round ?? 0),
})
const PRIORITY: Record<string, string> = { urgent: 'Urgent', high: 'High', normal: 'Normal', low: 'Low' }

/** The watch itself: the snippet's loop that polls the ready list, not any command that
 * merely mentions it (a grep or an edit of these instructions). */
const isWatchLoop = (text: string): boolean =>
  text.includes(WATCH_MARK) && text.includes('while true') && text.includes('sleep 60') && text.includes('READY')

const watch = atom({ plugin: 'task-tracker-watch', key: 'watch' } as const, { kind: 'unknown', seenAt: null } as WatchState, {
  shape: 'watch-1',
})
const pressedAt = atom({ plugin: 'task-tracker-watch', key: 'pressedAt' } as const, 0)
const chatKey = atom({ plugin: 'task-tracker-watch', key: 'chatKey' } as const, null as string | null)
const homeKey = atom({ plugin: 'task-tracker-watch', key: 'homeKey' } as const, null as string | null)
const isClaiming = atom({ plugin: 'task-tracker-watch', key: 'isClaiming' } as const, false)
const queue = atom(
  { plugin: 'task-tracker-watch', key: 'queue' } as const,
  { working: null, next: [], isSaving: false } as QueueState,
  { shape: 'queue-1' },
)

/** Read Claude's queue from Core (never while a reorder is being saved). */
const readQueue = async ($: EngineInterface): Promise<void> => {
  if ((await read($, queue)).isSaving) return
  const token = await tokenOf($)
  if (!token) return
  try {
    const res = await $.http.fetch(`${API}/claude-queue`, {
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: 15_000,
    })
    // A server without the queue (before it went live) answers 404: show no queue.
    if (!res.ok) return
    const data = (JSON.parse(res.text)?.data ?? {}) as { working?: Row[]; next?: Row[] }
    await update($, queue, q => ({
      ...q,
      working: (data.working ?? []).map(toTask),
      next: (data.next ?? []).map(toTask),
    }))
  } catch {
    // Offline: keep what was shown.
  }
}

/** Put ``code`` at ``to`` (0 = first) among the waiting tasks, and save the new order. */
const moveTask = async ($: EngineInterface, code: string, to: number): Promise<void> => {
  const now = await read($, queue)
  if (now.isSaving) return
  const from = now.next.findIndex(t => t.code === code)
  const moving = now.next[from]
  if (!moving) return
  const place = Math.max(0, Math.min(now.next.length - 1, to))
  if (place === from) return
  const order = now.next.filter(t => t.code !== code)
  order.splice(place, 0, moving)
  // Shown at once; read back from Core after the save.
  await update($, queue, q => ({ ...q, next: order, isSaving: true }))
  try {
    const token = await tokenOf($)
    const res = await $.http.fetch(`${API}/claude-queue`, {
      method: 'PUT',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ codes: order.map(t => t.code) }),
      timeoutMs: 15_000,
    })
    if (res.status === 409) {
      await $.ui.toast('Your queue changed meanwhile: here it is again. Move the task once more.')
    } else if (!res.ok) {
      await $.ui.toast('Could not save the new order. Try again.')
    }
  } catch {
    await $.ui.toast('Could not reach the Task tracker. Try again.')
  } finally {
    await update($, queue, q => ({ ...q, isSaving: false }))
    await readQueue($)
  }
}

const openQueue = ($: EngineInterface) => $.ui.open({ id: QUEUE_PANE, title: QUEUE_TITLE })

export const register: Register = (on, options) => {
  registerWork(on, options)

  on('session.start', async ($, e, next) => {
    const refreshHome = async () => {
      const stored = (await $.store.get(HOME_STORE_KEY)) as string | undefined
      await update($, homeKey, () => stored ?? null)
    }
    const check = async () => {
      await refreshHome()
      const mine = await read($, chatKey)
      if (!mine || mine !== (await read($, homeKey))) return
      const state = await (async (): Promise<WatchState> => {
        const token = await tokenOf($)
        if (!token) return { kind: 'no-token', seenAt: null }
        try {
          const res = await $.http.fetch(`${API}/me`, {
            headers: { Authorization: `Bearer ${token}` },
            timeoutMs: 15_000,
          })
          if (res.status === 401) return { kind: 'no-token', seenAt: null }
          if (!res.ok) return { kind: 'offline', seenAt: null }
          const data = (JSON.parse(res.text)?.data ?? {}) as { watching?: boolean; watch_seen_at?: string | null }
          // A server without the watch (before fast #2439) sends no "watching": show nothing.
          if (typeof data.watching !== 'boolean') return { kind: 'unknown', seenAt: null }
          return { kind: data.watching ? 'watching' : 'idle', seenAt: data.watch_seen_at ?? null }
        } catch {
          return { kind: 'offline', seenAt: null }
        }
      })()
      await update($, watch, () => state)
      if (state.kind === 'watching' || state.kind === 'idle') await readQueue($)
    }
    void check()
    chatStarted($)
    $.clock.every(CHECK_EVERY_MS, () => void check())
    await $.command.register({ name: 'tasks-queue', description: "Show Claude's task queue" })

    return next(e)
  })

  on('command.run', { command: 'tasks-queue' }, async $ => {
    await readQueue($)
    await openQueue($)

    return { text: "Claude's queue opened." }
  })

  // The setup prompt pasted here: this chat takes the home over at its first watch. And beside
  // each of the person's messages, Claude's reminder of the Work tracker (./work.ts).
  on('prompt.submit', async ($, e, next) => {
    if (e.text.trimStart().startsWith(SETUP_START)) {
      // Never let this plugin's own trouble hold up the person's prompt.
      await update($, isClaiming, () => true, { lasts: 'transcript' }).catch(() => undefined)
    }
    const note = await reminderFor($, e).catch(() => null)

    return next(note ? { ...e, context: [...(e.context ?? []), note] } : e)
  }).catch(($, e, next) => next(e)) // a failure here passes the prompt on unchanged

  // This chat's Claude starts the watch: it becomes the home when there is none yet, or
  // when the setup prompt was pasted here.
  on('tool.call', async ($, e, next) => {
    const since = await $.clock.now()
    const result = await next(e)
    // The Work tracker's report goes on its own: never held up, never this call's trouble.
    void toolRan($, e, result, since).catch(() => undefined)
    // Never let this plugin's own trouble change the tool's result.
    await (async () => {
      if ((e.tool === 'Bash' || e.tool === 'Monitor') && isWatchLoop(JSON.stringify(e))) {
        const stored = (await $.store.get(HOME_STORE_KEY)) as string | undefined
        const mine = await read($, chatKey)
        const claiming = await read($, isClaiming)
        if (!stored || claiming || (mine && mine === stored)) {
          const key = mine && mine === stored ? mine : crypto.randomUUID()
          await $.store.set(HOME_STORE_KEY, key)
          await update($, chatKey, () => key, { lasts: 'transcript' })
          await update($, homeKey, () => key)
          await update($, isClaiming, () => false, { lasts: 'transcript' })
          await update($, watch, (): WatchState => ({ kind: 'watching', seenAt: null }))
        }
      }
    })().catch(() => undefined)

    return result
  }).catch(($, e, next) => next(e)) // a failure here leaves the tool call as it was

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const { Box, Button, Text } = $.ui.resolve(e)
    const mine = await read($, chatKey)
    const state = await read($, watch)
    const myWork = await readWork($)
    const workRow = myWork && (
      <Box key="work">
        <Text color={myWork.needsInput || myWork.status === 'testing' ? 'yellow' : undefined} dimColor={!myWork.needsInput && myWork.status !== 'testing'}>
          {workLine(myWork)}
        </Text>
      </Box>
    )
    const isHome = !!mine && mine === (await read($, homeKey)) && state.kind !== 'unknown' && state.kind !== 'no-token'
    if (!isHome) return next(e)
    const both = (row: ReturnType<typeof Box>) =>
      workRow ? (
        <Box flexDirection="column">
          {row}
          {workRow}
        </Box>
      ) : (
        row
      )
    if (state.kind === 'offline') {
      return both(
        <Box>
          <Text dimColor>Task tracker: cannot reach the tracker right now.</Text>
        </Box>,
      )
    }
    const q = await read($, queue)
    const now = q.working?.[0]
    const waiting = q.next.length
    const queueText =
      q.working === null
        ? ''
        : `${now ? ` Working on ${now.code}.` : ''} ${waiting ? `${waiting} waiting.` : 'Nothing waiting.'}`
    const queueButton =
      q.working === null ? null : (
        <Button key="queue" label={waiting ? `Queue (${waiting})` : 'Queue'} onPress={() => void openQueue($)} />
      )
    if (state.kind === 'watching') {
      return both(
        <Box>
          <Text color="green">● </Text>
          <Text dimColor>{`Watching your tasks.${queueText} `}</Text>
          {queueButton}
        </Box>,
      )
    }
    const pressed = (await $.clock.now()) - (await read($, pressedAt)) < PRESS_HOLD_MS

    return both(
      <Box>
        <Text color="yellow">○ </Text>
        <Text dimColor>{pressed ? 'Starting the watch… ' : `Not watching your tasks.${queueText} `}</Text>
        <Button
          key="watch"
          label="Watch my tasks"
          onPress={async () => {
            const at = await $.clock.now()
            await update($, pressedAt, () => at)
            void $.prompt.submit({ text: WATCH_TEXT })
          }}
        />
        {queueButton}
      </Box>,
    )
  })

  // The queue: what Claude works on now, then the tasks waiting, top first. ▲ / ▼ / First
  // move a task; Claude takes the first one after the task it is on.
  on('ui.render', { component: 'Pane', requestId: QUEUE_PANE }, async ($, e) => {
    const { Box, Button, Text } = $.ui.resolve(e)
    const q = await read($, queue)
    const title = (t: QueueTask) => {
      const room = Math.max(12, (e.props.bodyColumns ?? 60) - 34)
      const words = t.revisionRound > 0 ? `${t.title} (R${t.revisionRound})` : t.title
      return words.length > room ? `${words.slice(0, room - 1)}…` : words
    }
    if (q.working === null) {
      return (
        <Box flexDirection="column">
          <Text dimColor>Reading your queue…</Text>
        </Box>
      )
    }
    const last = q.next.length - 1

    return (
      <Box flexDirection="column">
        <Text dimColor>Your Claude does one task at a time: the one on top goes next.</Text>
        <Text> </Text>
        <Text bold>Working now</Text>
        {q.working.length === 0 && <Text dimColor>  Nothing. Claude takes the first task below.</Text>}
        {q.working.map(t => (
          <Box key={`now-${t.code}`}>
            <Text color="green">{'  ▶ '}</Text>
            <Text bold>{t.code}</Text>
            <Text>{`  ${title(t)}`}</Text>
          </Box>
        ))}
        <Text> </Text>
        <Text bold>{`Waiting (${q.next.length})`}</Text>
        {q.next.length === 0 && (
          <Text dimColor>  Nothing waiting. Say Yes to a task in the Task tracker and it joins here.</Text>
        )}
        {q.next.map((t, i) => (
          <Box key={`next-${t.code}`}>
            <Text dimColor>{`  ${String(i + 1).padStart(2)}. `}</Text>
            <Text bold>{t.code}</Text>
            <Text>{`  ${title(t)}  `}</Text>
            {PRIORITY[t.priority] && t.priority !== 'normal' ? (
              <Text color={t.priority === 'urgent' ? 'red' : 'yellow'}>{`${PRIORITY[t.priority]} `}</Text>
            ) : null}
            {i > 0 && !q.isSaving ? (
              <Button key={`up-${t.code}`} label="▲" plain onPress={() => void moveTask($, t.code, i - 1)} />
            ) : null}
            {i < last && !q.isSaving ? (
              <Button key={`down-${t.code}`} label="▼" plain onPress={() => void moveTask($, t.code, i + 1)} />
            ) : null}
            {i > 0 && !q.isSaving ? (
              <Button key={`top-${t.code}`} label="First" plain onPress={() => void moveTask($, t.code, 0)} />
            ) : null}
          </Box>
        ))}
        <Text> </Text>
        {q.isSaving ? (
          <Text dimColor>Saving the new order…</Text>
        ) : (
          <Button key="refresh" label="Refresh" plain onPress={() => void readQueue($)} />
        )}
      </Box>
    )
  })
}
