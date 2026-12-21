// Vastranand Task tracker: the "Watch my tasks" button (owner, 21 Dec 2026).
//
// The button shows in ONE chat only: the one where the person set up their Claude with the
// Task tracker's setup prompt (its "start watching now" step makes it the home chat). Every
// other chat shows nothing. In the home chat, one line sits above the prompt: "Watching
// your tasks" while Core's token API GET /v1/tech-tasks/me says "watching", else "Not
// watching your tasks" with the button, which sends "watch my tasks" to this chat (the
// "## Tech tasks" block in ~/.claude/CLAUDE.md says what that does).
//
// Home: the first chat whose Claude starts the watch (a Bash / Monitor call that runs the
// snippet's loop over ?claude=ready&watch=1) becomes it, unless a home exists; a chat where the setup prompt
// is pasted again takes it over at its watch. The chat keeps its key with its transcript,
// so the button comes back when the chat is reopened. The token is read from
// $VASTRA_TT_TOKEN or ~/.config/vastranand/tt_token (or the older tt-token) and sent only
// to the tracker's API; it is never shown.
import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { WatchState } from '../types'

const API = 'https://api.vastranand.com/v1/tech-tasks'
const SETUP_START = 'Please set up my Claude for the Vastranand Task tracker'
const WATCH_MARK = 'claude=ready&watch=1'
const WATCH_TEXT = 'watch my tasks'
const HOME_STORE_KEY = 'homeKey'
const CHECK_EVERY_MS = 30_000
const PRESS_HOLD_MS = 150_000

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

export const register: Register = on => {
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
        let token = ((await $.env.get('VASTRA_TT_TOKEN')) ?? '').trim()
        const home = await $.env.get('HOME')
        // tt_token is where the setup prompt keeps it; tt-token is an older place.
        for (const name of ['tt_token', 'tt-token']) {
          if (token || !home) break
          token = await $.fs
            .read(`${home}/.config/vastranand/${name}`)
            .then(t => (typeof t === 'string' ? t.trim() : ''))
            .catch(() => '')
        }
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
    }
    void check()
    $.clock.every(CHECK_EVERY_MS, () => void check())

    return next(e)
  })

  // The setup prompt pasted here: this chat takes the home over at its first watch.
  on('prompt.submit', async ($, e, next) => {
    if (e.text.trimStart().startsWith(SETUP_START)) {
      // Never let this plugin's own trouble hold up the person's prompt.
      await update($, isClaiming, () => true, { lasts: 'transcript' }).catch(() => undefined)
    }

    return next(e)
  }).catch(($, e, next) => next(e)) // a failure here passes the prompt on unchanged

  // This chat's Claude starts the watch: it becomes the home when there is none yet, or
  // when the setup prompt was pasted here.
  on('tool.call', async ($, e, next) => {
    const result = await next(e)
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
    const mine = await read($, chatKey)
    const state = await read($, watch)
    if (
      e.props.hasSurvey ||
      !mine ||
      mine !== (await read($, homeKey)) ||
      state.kind === 'unknown' ||
      state.kind === 'no-token'
    ) {
      return next(e)
    }
    const { Box, Button, Text } = $.ui.resolve(e)
    if (state.kind === 'watching') {
      return (
        <Box>
          <Text color="green">● </Text>
          <Text dimColor>Watching your tasks: a Yes in an email starts the task here within a minute.</Text>
        </Box>
      )
    }
    if (state.kind === 'offline') {
      return (
        <Box>
          <Text dimColor>Task tracker: cannot reach the tracker right now.</Text>
        </Box>
      )
    }
    const pressed = (await $.clock.now()) - (await read($, pressedAt)) < PRESS_HOLD_MS

    return (
      <Box>
        <Text color="yellow">○ </Text>
        <Text dimColor>{pressed ? 'Starting the watch… ' : 'Not watching your tasks. '}</Text>
        <Button
          key="watch"
          label="Watch my tasks"
          onPress={async () => {
            const now = await $.clock.now()
            await update($, pressedAt, () => now)
            void $.prompt.submit({ text: WATCH_TEXT })
          }}
        />
      </Box>
    )
  })
}
