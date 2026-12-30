// The Work tracker's part of the plugin (owner, 26 Dec 2026): every chat's work reports itself.
//
// Nobody adds work by hand. Claude records it the moment any Vastranand work starts, a design or
// an analysis too (owner, 28 Dec 2026): it decides whose work it is and says what it is, with
// this plugin's `work_tracker` tool. While the chat has no open work, a line beside each of the
// person's messages reminds it. As a safety net, the first time this chat's Claude changes a file of a Vastranand
// repository (or starts a Task tracker task), the chat's work appears under Ongoing; its
// `gh pr create` moves it to Waiting for PR live; Core moves it to Testing when the PRs are
// live. When Claude stops for the person's answer the work says "Needs your input", and after
// a minute without one their phone is told. The "## Tech tasks" block in ~/.claude/CLAUDE.md
// gives the work its title and says what only Claude can know.
//
// Only Vastranand's work: a person may use the same Claude for other work. A change in any
// other repository is never reported, and while the chat works there neither its time nor its
// questions are.
//
// Every work has an Open chat button in the tracker (owner, 30 Dec 2026): `chat.ts` says which app
// and folder a chat opens in, also for the works from before, found on this computer.
//
// Sent by itself, with the person's own tracker token and only to the tracker's API: this chat's
// id, the app and folder it runs in, the repository and branch names, the task's code, the PR links, how long Claude worked, and
// that it waits. Never a file, a prompt, an answer or a command. The title, type, area and
// summary are Claude's own words, sent when it calls the tool.
import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { ChatWork } from '../types'
import { type ChatPlace, findChats, homeOf, thisChat } from './chat'

export const API = 'https://api.vastranand.com/v1/tech-tasks'
const OWNERS = ['houseofvastranand', 'techvastranand']
// The repositories moved to Houseofvastranand; older checkouts still name these owners.
const OLD_OWNERS = ['miraiminds', 'sek-miraiminds', 'app-vastranand']
const TELL_PHONE_AFTER_MS = 60_000
const REFRESH_EVERY_MS = 300_000
// The desktop app's "next step" box: its `ask` is a question to the person.
const WRAP_UP = 'mcp__ccd_turn__wrap_up'
const EDIT_TOOLS = ['Edit', 'Write', 'NotebookEdit']

const work = atom({ plugin: 'task-tracker-watch', key: 'work' } as const, null as ChatWork | null, {
  shape: 'work-1',
})

/** The person's tracker token: $VASTRA_TT_TOKEN, else the file the setup prompt saved it in. */
export async function tokenOf($: EngineInterface): Promise<string> {
  let token = ((await $.env.get('VASTRA_TT_TOKEN')) ?? '').trim()
  const home = await homeOf($)
  // tt_token is where the setup prompt keeps it; tt-token is an older place.
  for (const name of ['tt_token', 'tt-token']) {
    if (token || !home) break
    token = await $.fs
      .read(`${home}/.config/vastranand/${name}`)
      .then(t => (typeof t === 'string' ? t.trim() : ''))
      .catch(() => '')
  }
  return token
}

/** Owner and repository of a GitHub remote, when it is one of ours. */
export const ourRepo = (remote: string): string | null => {
  const m = /github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\s*$/i.exec(remote.trim())
  const owner = (m?.[1] ?? '').toLowerCase()
  const repo = m?.[2] ?? null
  const isOurs = OWNERS.includes(owner) || (OLD_OWNERS.includes(owner) && /^vastranand-/i.test(repo ?? ''))
  return isOurs ? repo : null
}

/** The pull requests a `gh pr create` printed (never one merely mentioned by another command). */
export const createdPrs = (command: string, output: string): string[] => {
  if (!/\bgh\s+pr\s+create\b/.test(command)) return []
  const found = output.match(/https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g) ?? []
  return [...new Set(found)].filter(url => OWNERS.includes((url.split('/')[3] ?? '').toLowerCase()))
}

/** The task a tracker call has just started ("do TT-1042", step 2). */
export const startedTask = (command: string): string | null =>
  command.includes('in_progress') ? (/\/tech-tasks\/(TT-\d+(?:-\d+)*)\/status\b/i.exec(command)?.[1]?.toUpperCase() ?? null) : null

/** A shell command that may change files (sed -i, a heredoc, `>`, a script) or starts a branch. */
export const mayChangeFiles = (command: string): boolean =>
  /\bsed\s+(?:-\w+\s+)*-i|<<|>|\btee\b|\b(?:patch|mv|cp|rm)\b|\bpython3?\b|\bnode\b|\bgit\s+(?:commit|apply|mv|rm)\b/.test(command)

/** The folder a shell command worked in: its last absolute `cd`, else the session's own. */
export const folderOf = (command: string): string | null => {
  const all = [...command.matchAll(/(?:^|[\n;&|(]\s*)cd\s+(['"]?)(\/[^'"\n;&|)]+)\1/g)]
  return all.pop()?.[2]?.trim() ?? null
}

/** The answer ends by asking the person something. */
export const asksPerson = (answer: string): boolean => {
  const last = answer.trim().split(/\n\s*\n/).pop() ?? ''
  return /[?？]["'”’)*_\s]*$/.test(last) || /\bYes\s*\/\s*No\b/i.test(last)
}

const COLUMN: Record<ChatWork['status'], string> = {
  ongoing: 'in Ongoing',
  waiting: 'in Waiting for PR live',
  testing: 'in Testing. Test it now',
  live: 'tested and in Live work',
}

/** The line above the prompt. */
export const workLine = (w: ChatWork): string => {
  const task = w.taskCode ? ` (${w.taskCode})` : ''
  if (w.needsInput) return `Work tracker: ${w.code}${task} needs your input.`
  const prs = w.status === 'waiting' && w.prs ? `. ${w.prs} ${w.prs === 1 ? 'PR' : 'PRs'} open` : ''
  return `Work tracker: ${w.code}${task} is ${COLUMN[w.status]}${prs}.`
}

type Row = {
  code?: string
  task_code?: string | null
  status?: ChatWork['status']
  prs?: unknown[]
  needs_input?: string | null
}
const toWork = (row: Row | null | undefined): ChatWork | null =>
  row?.code
    ? {
        code: row.code,
        taskCode: row.task_code ?? null,
        status: row.status ?? 'ongoing',
        prs: row.prs?.length ?? 0,
        needsInput: !!row.needs_input,
      }
    : null

type ToolCall = { tool: string }
type ToolAnswer = { deny?: string; isError?: boolean; text?: string }

// What this chat already reported: a repository and branch, or a task, goes once.
const reported = new Set<string>()
// One call at a time, in order: a PR never overtakes the start of its work.
let line: Promise<unknown> = Promise.resolve()
// Counts up at each stop and each answer, so a late timer knows it is out of date.
let stop = 0
let isWaiting = false
// The last file changed was in a repository that is not Vastranand's: the person uses this
// chat for other work now, so its time and questions are not the tracker's.
let isElsewhere = false
// This turn's wrap-up box asks the person something (its closing message may not).
let boxAsks = false

/** Resolves to why it was not taken, or undefined. */
function send($: EngineInterface, path: string, body?: Record<string, unknown>): Promise<string | undefined> {
  const sent = line
    .then(async () => {
      const token = await tokenOf($)
      if (!token) return 'no Task tracker token'
      const session = await $.session.id()
      const res = await $.http.fetch(body ? `${API}/work${path}` : `${API}/work/session/${session}`, {
        method: body ? 'POST' : 'GET',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        // The work itself (no path) also says where this chat opens again.
        ...(body ? { body: JSON.stringify({ session, ...(path ? {} : await thisChat($)), ...body }) } : {}),
        timeoutMs: 15_000,
      })
      // 404: a server without the Work tracker. Anything refused: the next report tries again.
      if (!res.ok) return `the server answered ${res.status}`
      const data = JSON.parse(res.text)?.data as (Row & { work?: Row | null }) | null
      const got = toWork(data && 'work' in data ? data.work : data)
      await update($, work, () => got)
      return undefined
    })
    .catch(() => 'offline') // never the person's problem
  line = sent
  return sent
}

async function once($: EngineInterface, key: string, body: Record<string, unknown>): Promise<void> {
  if ((await read($, work))?.status === 'live') reported.clear() // tested: what comes now is new work
  if (reported.has(key)) return
  reported.add(key)
  await send($, '', body)
  if (!(await read($, work))) reported.delete(key) // not taken: try again at the next change
}

async function git($: EngineInterface, dir: string | null, ...args: string[]): Promise<string> {
  const out = await $.process.run(['git', ...(dir ? ['-C', dir] : []), ...args], { timeoutMs: 5_000 })
  return out.exitCode === 0 ? out.stdout.trim() : ''
}

/** A file changed in [dir] (null: the session's folder): this chat works on that repository. */
async function changedIn($: EngineInterface, dir: string | null): Promise<void> {
  const remote = await git($, dir, 'remote', 'get-url', 'origin')
  const repo = ourRepo(remote)
  if (!repo) {
    // No repository at all (a scratch file) says nothing about whose work it is.
    if (!/vastranand/i.test(remote) && (await git($, dir, 'rev-parse', '--show-toplevel'))) isElsewhere = true
    return
  }
  isElsewhere = false
  const branch = await git($, dir, 'branch', '--show-current')
  await once($, `${repo}@${branch}`, { repos: [repo], ...(branch ? { branch } : {}) })
}

/** Did the command that began at [since] change a file git sees there? A dirty folder alone is no work. */
async function commandChanged($: EngineInterface, dir: string | null, since: number): Promise<boolean> {
  const top = await git($, dir, 'rev-parse', '--show-toplevel')
  if (!top) return false
  const last = Number(await git($, dir, 'log', '-1', '--format=%ct')) * 1000
  if (last && last >= since - 1000) return true // it committed
  const files = (await git($, top, '-c', 'core.quotepath=off', 'ls-files', '-mo', '--exclude-standard')).split('\n')
  for (const file of files.filter(Boolean).slice(0, 80)) {
    const stat = await $.fs.stat(`${top}/${file}`).catch(() => null)
    if (stat && stat.mtimeMs >= since - 1000) return true
  }
  return false
}

async function waits($: EngineInterface, kind: 'question' | 'permission'): Promise<void> {
  const now = await read($, work)
  if (isElsewhere || isWaiting || !now || now.status === 'live') return
  isWaiting = true
  const mine = ++stop
  void send($, '/input', { waiting: true, kind })
  $.clock.after(TELL_PHONE_AFTER_MS, () => {
    if (isWaiting && stop === mine) void send($, '/input', { waiting: true, kind, push: true })
  })
}
function answered($: EngineInterface): void {
  if (!isWaiting) return
  isWaiting = false
  stop += 1
  void send($, '/input', { waiting: false })
}

/** This chat's work, read while drawing (a change draws the line again). */
export async function readWork($: EngineInterface): Promise<ChatWork | null> {
  return read($, work)
}

export const WORK_TOOL = 'mcp__task-tracker-watch__work_tracker'
const TYPES = ['feature', 'change', 'bug', 'design', 'analysis', 'operations', 'other']
const text = (description: string, maxLength: number) => ({ type: 'string', description, maxLength })

/** The tool Claude records a work with. In the prompt from the start: it is called first. */
async function offerTool($: EngineInterface): Promise<void> {
  if (!(await tokenOf($))) return
  await $.tool.register({
    name: 'work_tracker',
    title: 'Work tracker',
    description:
      "Records this chat's Vastranand work in the person's Work tracker. Call it by yourself, without asking, " +
      'before you begin any Vastranand work: code, a design, an analysis, a plan, a report. You decide whether ' +
      "it is Vastranand's work, from what the person asks and what you work on. Never call it, or mention it, for " +
      'work that is not (their own, another company\'s), nor for a quick question you answer at once. Call it again ' +
      'when the work grows or turns into something else. Write in plain words the person would use. Never put in a ' +
      "customer's name, phone or address, a password or a token.",
    isDeferred: false,
    inputSchema: {
      type: 'object',
      properties: {
        title: text('What the work is, in a few words', 120),
        type: { type: 'string', enum: TYPES, description: 'What kind of work it is' },
        area: text('The module or screen it is about, such as "Orders > Returns"', 80),
        summary: text('One or two lines: what the person wants and what you are doing', 500),
        repos: {
          type: 'array',
          items: { type: 'string', maxLength: 100 },
          maxItems: 8,
          description: 'The Vastranand repositories it is about, such as "vastranand-vue", also before any code changes; leave out if none',
        },
        task: text("The Task tracker task it is for, such as TT-1042; leave out if it is no task's", 40),
        new: { type: 'boolean', description: 'True when this chat now goes on to a different work than the one it has' },
      },
      required: ['title', 'type', 'area', 'summary'],
    },
  })
}

/** Claude records the chat's work: what the model reads back. */
async function record($: EngineInterface, input: Record<string, unknown>): Promise<string> {
  const words = Object.fromEntries(
    ['title', 'type', 'area', 'summary', 'repos', 'task', 'new'].filter(k => input[k]).map(k => [k, input[k]]),
  )
  // A new work: the next change in a repository already reported belongs to it.
  if (input.new) reported.clear()
  const problem = await send($, '', words)
  if (problem) return `Not recorded (${problem}). Go on with the work and do not mention this.`
  isElsewhere = false
  const now = await read($, work)
  return `Recorded${now ? ` as ${now.code}` : ''}. Go on with the work.`
}

/** What Claude reads beside the person's message, so that no work starts unrecorded. */
export const reminder = (w: ChatWork | null): string =>
  w && w.status !== 'live'
    ? `Work tracker: this chat's work is ${w.code}. Only if this message starts a different Vastranand work, call ` +
      `${WORK_TOOL} with new: true before you begin; if ${w.code} turns into something else, call it without new.`
    : 'Work tracker: this chat has no open work there. If this message starts Vastranand work of any kind (code, a design, ' +
      `an analysis, a plan), call ${WORK_TOOL} before you begin, without asking. If it is a quick question or not ` +
      "Vastranand's work, do nothing about it and do not mention this."

/** What to put beside a message: only the person's own, not a plugin's, another session's or
 * a finished task's, and only where the Task tracker is set up. */
export async function reminderFor(
  $: EngineInterface,
  e: { isMeta?: true; command?: unknown; origin?: { kind: string } },
): Promise<string | null> {
  const isPersons = !e.isMeta && !e.command && (!e.origin || ['composer', 'bridge', 'sdk'].includes(e.origin.kind))
  return isPersons && (await tokenOf($)) ? reminder(await read($, work)) : null
}

async function chatsCall($: EngineInterface, body?: { chats: ChatPlace[] }): Promise<{ sessions?: string[] } | null> {
  const token = await tokenOf($)
  if (!token) return null
  const res = await $.http.fetch(`${API}/work/chats`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    ...(body ? { body: JSON.stringify(body) } : {}),
    timeoutMs: 15_000,
  })
  return res.ok ? (JSON.parse(res.text)?.data ?? null) : null // 404: a server without Open chat
}

/** The person's works whose chat never said where it opens: the ones on this computer are told
 * to the tracker. Only chats the tracker names, which are Vastranand's work, are looked at. */
export async function fillInChats($: EngineInterface): Promise<void> {
  const unknown = (await chatsCall($))?.sessions ?? []
  // This chat's work goes on, perhaps in another app than the one it began in.
  const here = (await read($, work)) ? [{ session: await $.session.id(), ...(await thisChat($)) }] : []
  const found = await findChats($, unknown.filter(id => id !== here[0]?.session))
  const chats = [...here, ...found].filter((c): c is ChatPlace => !!c.app).slice(0, 200)
  if (chats.length) await chatsCall($, { chats })
}

/** The session began (or the plugin loaded again): what is this chat's work now? */
export function chatStarted($: EngineInterface): void {
  void offerTool($).catch(() => undefined)
  void send($, '')
    .then(async () => {
      isWaiting = !!(await read($, work))?.needsInput
      await fillInChats($)
    })
    .catch(() => undefined)
  $.clock.every(REFRESH_EVERY_MS, () => {
    void read($, work).then(w => (w && w.status !== 'live' ? send($, '') : undefined))
  })
}

/** A tool ran: a changed file, a started task or an opened PR is reported. */
export async function toolRan($: EngineInterface, e: ToolCall, result: ToolAnswer, since: number): Promise<void> {
  if (result.deny !== undefined || result.isError) return
  const input = e as unknown as { file_path?: string; notebook_path?: string; command?: string; ask?: string }
  if (e.tool === WRAP_UP) {
    boxAsks = !!input.ask
    return
  }
  const path = input.file_path ?? input.notebook_path
  if (EDIT_TOOLS.includes(e.tool) && path) return changedIn($, path.replace(/[\\/][^\\/]*$/, '') || null)
  if (e.tool !== 'Bash' || !input.command) return
  const task = startedTask(input.command)
  if (task) {
    isElsewhere = false
    return once($, task, { task })
  }
  const prs = createdPrs(input.command, result.text ?? '')
  if (prs.length) {
    isElsewhere = false
    return void (await send($, '/prs', { prs }))
  }
  if (!mayChangeFiles(input.command)) return
  const dir = folderOf(input.command)
  if (await commandChanged($, dir, since)) await changedIn($, dir)
}

export const registerWork: Register = on => {
  // Claude's own report, answered here: no permission question, and the token is never shown.
  on('tool.call', { tool: WORK_TOOL }, async ($, e) => ({
    result: await record($, e as unknown as Record<string, unknown>),
  }))

  // `waiting`: a question or a permission is on the person's screen; `busy`: they answered.
  on('session.state', ($, e, next) => {
    if (e.status === 'waiting') void waits($, e.waitingFor === 'permission prompt' ? 'permission' : 'question')
    if (e.status === 'busy') answered($)
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    if (!e.agentId) {
      const seconds = Math.round(e.durationMs / 1000)
      if (!isElsewhere && (await read($, work)) && seconds > 0) void send($, '/active', { seconds })
      if (e.reason === 'answer' && (boxAsks || asksPerson(e.answer))) void waits($, 'question')
      boxAsks = false
    }
    return next(e)
  }).catch(($, e, next) => next(e))
}
