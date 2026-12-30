import { expect, mock, test } from 'claude-code/testing'

import { placeIn } from './chat'
import { asksPerson, createdPrs, folderOf, mayChangeFiles, ourRepo, reminder, startedTask, WORK_TOOL, workLine } from './work'

const PR = 'https://github.com/Houseofvastranand/vastranand-fast/pull/11'

test('only our repositories, the PRs just opened and a task just started count', () => {
  expect(ourRepo('git@github.com:Houseofvastranand/vastranand-fast.git')).toBe('vastranand-fast')
  expect(ourRepo('https://github.com/techvastranand/vastranand-io')).toBe('vastranand-io')
  expect(ourRepo('https://github.com/someone/else.git')).toBe(null)
  // A checkout from before the repositories moved.
  expect(ourRepo('https://github.com/MiraiMinds/vastranand-fast.git')).toBe('vastranand-fast')
  expect(ourRepo('https://github.com/sek-MiraiMinds/vastranand-vue.git')).toBe('vastranand-vue')
  expect(ourRepo('git@github.com:app-vastranand/vastranand-adminapp.git')).toBe('vastranand-adminapp')
  expect(ourRepo('https://github.com/MiraiMinds/another-client.git')).toBe(null)
  expect(createdPrs('gh pr create --base development', `Creating…\n${PR}\n`)).toEqual([PR])
  expect(createdPrs('gh pr list', PR)).toEqual([])
  expect(createdPrs('gh pr create', 'https://github.com/x/y/pull/1')).toEqual([])
  const start = `curl -X POST https://api.vastranand.com/v1/tech-tasks/TT-1042/status -d '{"status":"in_progress"}'`
  expect(startedTask(start)).toBe('TT-1042')
  expect(startedTask(start.replace('in_progress', 'testing'))).toBe(null)
})

test('a question at the end of the answer waits for the person', () => {
  expect(asksPerson('Done.\n\nShall I open the PR? Yes / No')).toBe(true)
  expect(asksPerson('क्या मैं PR खोलूँ?')).toBe(true)
  expect(asksPerson('**Which one first?**')).toBe(true)
  expect(asksPerson('Why did it fail? The token was old.\n\nIt is fixed now.')).toBe(false)
})

test('the line says where the work is', () => {
  const w = { code: 'WK-118', taskCode: null, status: 'waiting', prs: 2, needsInput: false } as const
  expect(workLine(w)).toBe('Work tracker: WK-118 is in Waiting for PR live. 2 PRs open.')
  expect(workLine({ ...w, taskCode: 'TT-1042', status: 'testing' })).toBe(
    'Work tracker: WK-118 (TT-1042) is in Testing. Test it now.',
  )
  expect(workLine({ ...w, needsInput: true })).toBe('Work tracker: WK-118 needs your input.')
})

test('Claude is reminded to record work, and told apart from work already there', () => {
  expect(reminder(null)).toContain('no open work')
  const open = { code: 'WK-7', taskCode: null, status: 'ongoing', prs: 0, needsInput: false } as const
  expect(reminder(open)).toContain('WK-7')
  expect(reminder(open)).toContain('new: true')
  // Tested and live: what comes now is new work.
  expect(reminder({ ...open, status: 'live' })).toContain('no open work')
})

test("Claude records a design with no code, by the plugin's own tool", async ($, on) => {
  const sent: Record<string, unknown>[] = []
  let status = 200
  let asked: readonly string[] = []
  on('env.get', (_, e) => ({ value: { VASTRA_TT_TOKEN: 'vtt_test', CLAUDE_CODE_ENTRYPOINT: 'claude-vscode' }[e.name] }))
  on('session.id', () => ({ value: 'chat-1' }))
  on('session.root', () => ({ value: '/home/ravi/vastranand' }))
  on('http.fetch', (_, e) => {
    sent.push(JSON.parse(String(e.init?.body)))
    const data = { code: 'WK-9', status: 'ongoing', prs: [], needs_input: null }
    return { value: { status, ok: status === 200, headers: {}, text: JSON.stringify({ data }) } }
  })
  on('prompt.submit', (_, e) => {
    asked = e.context ?? []
    return { text: e.text, context: e.context }
  })
  await $.prompt.submit({ text: 'Design the returns screen' } as never)
  expect(asked).toEqual([reminder(null)])
  // Not the person's own words: a finished task's notice.
  await $.prompt.submit({ text: 'Task done', origin: { kind: 'task-notification' } } as never)
  expect(asked).toEqual([])

  const call = { tool: WORK_TOOL, title: 'Returns screen', type: 'design', area: 'Orders', summary: 'Five tabs.' }
  const done = await $.tool.call(call as never)
  const place = { app: 'claude-vscode', folder: '/home/ravi/vastranand' }
  expect(sent).toEqual([{ session: 'chat-1', ...place, title: 'Returns screen', type: 'design', area: 'Orders', summary: 'Five tabs.' }])
  expect(done.result).toBe('Recorded as WK-9. Go on with the work.')
  status = 422
  expect((await $.tool.call(call as never)).result).toContain('Not recorded (the server answered 422)')
})

test('a shell command that edits is told from one that reads, with its folder', () => {
  expect(mayChangeFiles("sed -i 's/a/b/' x.ts")).toBe(true)
  expect(mayChangeFiles("python3 - <<'E'\nE")).toBe(true)
  expect(mayChangeFiles('git status --short')).toBe(false)
  expect(folderOf('cd /w/fast && git add . ; cd /w/vue; ls')).toBe('/w/vue')
  expect(folderOf('ls')).toBe(null)
})

test("a chat's work reports itself: first change, PR, time, and waiting for the person", async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  const sent: [string, Record<string, unknown>][] = []
  let row: Record<string, unknown> | null = null
  let changedAt = 0
  on('env.get', (_, e) => ({ value: e.name === 'VASTRA_TT_TOKEN' ? 'vtt_test' : undefined }))
  on('session.id', () => ({ value: 'chat-1' }))
  on('fs.stat', () => ({ value: { kind: 'file', size: 1, mtimeMs: changedAt, isLink: false } }))
  on('process.run', (_, e) => {
    const isOther = e.argv.includes('/w/other')
    const out = isOther
      ? e.argv.includes('remote')
        ? 'git@github.com:someone/shop.git'
        : '/w/other'
      : e.argv.includes('remote')
      ? 'git@github.com:Houseofvastranand/vastranand-vue.git'
      : e.argv.includes('--show-toplevel')
        ? '/w/vue'
        : e.argv.includes('ls-files')
          ? 'src/a.ts'
          : e.argv.includes('log')
            ? '1'
            : 'feat/rack-list'
    return {
      value: { exitCode: 0, stdout: `${out}\n`, stderr: '', isStdoutTruncated: false, isStderrTruncated: false },
    }
  })
  on('http.fetch', (_, e) => {
    const path = e.url.split('/tech-tasks')[1] ?? ''
    if (path.startsWith('/work') && e.init?.method === 'POST') {
      const { session, ...body } = JSON.parse(String(e.init.body))
      expect(session).toBe('chat-1')
      sent.push([path, body])
      row = {
        code: 'WK-1',
        status: path === '/work/prs' || row?.status === 'waiting' ? 'waiting' : 'ongoing',
        prs: [],
        needs_input: body.waiting ? body.kind : null,
      }
    }
    const data = /input|active|session/.test(path) ? { work: row } : row
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ data }) } }
  })
  on('tool.call', (_, e) => ({ result: {}, text: e.tool === 'Bash' ? PR : 'ok' }) as never)
  on('session.state', (_, e) => ({ status: e.status }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  const did = async () => {
    await clock.advance(0)
    return sent.splice(0)
  }
  const turn = (answer: string) =>
    $.turn.complete({ answer, durationMs: 42_000, isAborted: false, turnId: 't', reason: 'answer' })

  // Reading, or a folder that was dirty before, is no work.
  await $.tool.call({ tool: 'Bash', command: 'git status --short' } as never)
  await $.tool.call({ tool: 'Bash', command: 'cat > /tmp/x <<E' } as never)
  expect(await did()).toEqual([])

  // Other work with the same Claude is none of the tracker's.
  await $.tool.call({ tool: 'Write', file_path: '/w/other/a.ts', content: 'x' } as never)
  expect(await did()).toEqual([])
  await turn('Shall I go on? Yes / No')
  expect(await did()).toEqual([])

  changedAt = 1_000_000
  await $.tool.call({ tool: 'Bash', command: "cd /w/vue && sed -i 's/a/b/' src/a.ts" } as never)
  expect(await did()).toEqual([['/work', { repos: ['vastranand-vue'], branch: 'feat/rack-list' }]])
  await $.tool.call({ tool: 'Write', file_path: '/w/vue/src/b.ts', content: 'x' } as never)
  expect(await did()).toEqual([])

  await $.tool.call({ tool: 'Bash', command: 'gh pr create --base development' } as never)
  expect(await did()).toEqual([['/work/prs', { prs: [PR] }]])

  // A question: the tag at once, the phone after a minute, and gone with the answer.
  await turn('Shall I open the PR? Yes / No')
  expect(await did()).toEqual([
    ['/work/active', { seconds: 42 }],
    ['/work/input', { waiting: true, kind: 'question' }],
  ])
  await clock.advance(60_000)
  expect(await did()).toEqual([['/work/input', { waiting: true, kind: 'question', push: true }]])
  await $.session.state({ status: 'busy' })
  expect(await did()).toEqual([['/work/input', { waiting: false }]])

  // Answered within the minute: the phone stays quiet.
  await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
  expect(await did()).toEqual([['/work/input', { waiting: true, kind: 'permission' }]])
  await $.session.state({ status: 'busy' })
  expect(await did()).toEqual([['/work/input', { waiting: false }]])
  await clock.advance(60_000)
  expect(await did()).toEqual([])

  // The app's next-step box asks, the closing message does not.
  await $.tool.call({ tool: 'mcp__ccd_turn__wrap_up', ask: 'Which one first?', recap: 'Done.' } as never)
  await turn('Both are ready.')
  expect((await did()).map(([path]) => path)).toEqual(['/work/active', '/work/input'])
  await $.session.state({ status: 'busy' })
  await did()

  // The same chat goes on to other work: no time, no question. Back in ours: again.
  await $.tool.call({ tool: 'Write', file_path: '/w/other/b.ts', content: 'x' } as never)
  expect(await did()).toEqual([])
  await turn('Shall I go on? Yes / No')
  expect(await did()).toEqual([])
  await $.tool.call({ tool: 'Write', file_path: '/w/vue/src/c.ts', content: 'x' } as never)
  await did()
  await turn('Done.')
  expect((await did()).map(([path]) => path)).toEqual(['/work/active'])
})

test("a chat's app and folder are read from the top of its file", () => {
  const head = [
    '{"type":"queue","sessionId":"a"}',
    '{"cwd":"/home/ravi/other","entrypoint":"claude-vscode","message":"a \\"cwd\\":\\"/no\\" b"}',
    '{"cwd":"/home/ravi/my.work","entrypoint":"cli"}',
  ].join('\n')
  // Kept in the folder's own folder of chats: that one it was started in.
  expect(placeIn(head, '-home-ravi-my-work')).toEqual({ app: 'claude-vscode', folder: '/home/ravi/my.work' })
  expect(placeIn(head, 'renamed')).toEqual({ app: 'claude-vscode', folder: '/home/ravi/other' })
  expect(placeIn('{"cwd":"C:\\\\Work\\\\x","entrypoint":"cli"}', 'C--Work-x')).toEqual({ app: 'cli', folder: 'C:\\Work\\x' })
  expect(placeIn('not a chat', 'x')).toEqual({})
})

test("a new chat fills in the older works' chats of this computer, and looks at no other", async ($, on) => {
  const clock = mock.clock(on, { now: 1_000_000 })
  let env: Record<string, string> = { VASTRA_TT_TOKEN: 'vtt_test', HOME: '/h', CLAUDE_CODE_ENTRYPOINT: 'claude-desktop' }
  let row: Record<string, unknown> | null = null
  const opened: string[] = []
  const sent: unknown[] = []
  const dirs: Record<string, string[]> = { '-w-fast': ['mine.jsonl', 'private.jsonl'], '-w-vue': ['old.jsonl', 'notes.txt'] }
  on('env.get', (_, e) => ({ value: env[e.name] }))
  on('session.id', () => ({ value: 'chat-1' }))
  on('session.root', () => ({ value: '/w/here' }))
  on('store.get', () => ({ value: undefined }))
  on('tool.register', () => ({ value: undefined }) as never)
  on('command.register', () => ({ value: undefined }) as never)
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('fs.list', (_, e) => {
    const dir = String(e.path).split('/projects')[1]?.slice(1) ?? ''
    const entry = (name: string, kind: 'dir' | 'file') => ({ name, kind, size: 1, mtimeMs: 1, isLink: false })
    return { value: dir ? (dirs[dir] ?? []).map(n => entry(n, 'file')) : Object.keys(dirs).map(n => entry(n, 'dir')) }
  })
  on('fs.read', (_, e) => {
    opened.push(String(e.path))
    return { value: `{"cwd":"/w/${String(e.path).includes('fast') ? 'fast' : 'vue'}","entrypoint":"claude-vscode"}` } as never
  })
  on('http.fetch', (_, e) => {
    const path = e.url.split('/tech-tasks')[1] ?? ''
    if (path === '/work/chats' && e.init?.method === 'POST') sent.push(JSON.parse(String(e.init.body)))
    const data = path === '/work/chats' ? { sessions: ['mine', 'old', 'elsewhere'] } : { work: row }
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ data }) } }
  })
  const start = async () => {
    await $.session.start({ source: 'startup', cwd: '/w/here' } as never)
    await clock.advance(0)
    return sent.splice(0)
  }
  expect(await start()).toEqual([
    {
      chats: [
        { session: 'mine', app: 'claude-vscode', folder: '/w/fast' },
        { session: 'old', app: 'claude-vscode', folder: '/w/vue' },
      ],
    },
  ])
  expect(opened).toEqual(['/h/.claude/projects/-w-fast/mine.jsonl', '/h/.claude/projects/-w-vue/old.jsonl'])

  // This chat has a work: it says where it runs now. In WSL or over SSH no folder is sent.
  row = { code: 'WK-1', status: 'ongoing', prs: [], needs_input: null }
  env = { ...env, WSL_DISTRO_NAME: 'Ubuntu' }
  expect(await start()).toEqual([
    {
      chats: [
        { session: 'chat-1', app: 'claude-desktop' },
        { session: 'mine', app: 'claude-vscode' },
        { session: 'old', app: 'claude-vscode' },
      ],
    },
  ])
})
