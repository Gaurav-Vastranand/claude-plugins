import { expect, test } from 'claude-code/testing'

const PANE = {
  plugin: 'task-tracker-watch',
  component: 'Pane',
  requestId: 'claude-queue',
  props: {
    title: "Claude's queue",
    isFocused: false,
    bodyColumns: 80,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 30 },
    view: {},
  },
} as const

const row = (code: string, title: string) => ({ code, title, priority: 'normal', revision_round: 0 })

test("the queue pane shows what Claude works on and moves a task up, on every surface", async ($, on) => {
  let next = [row('TT-2', 'Two'), row('TT-3', 'Three')]
  const puts: string[][] = []
  on('env.get', () => ({ value: 'vtt_test' }))
  on('command.register', () => ({ value: { command: 'tasks-queue' } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('http.fetch', (_, e) => {
    if (e.init?.method === 'PUT') {
      const codes = JSON.parse(String(e.init.body)).codes as string[]
      puts.push(codes)
      next = codes.map(c => next.find(t => t.code === c)!)
    }
    const data = { working: [row('TT-1', 'One')], next }
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify({ data }) } }
  })

  await $.command.run({ command: 'tasks-queue', args: '', origin: { kind: 'user' } } as never)

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect((await ui.find({ type: 'Text', text: /^TT-1$/ }))?.text).toBe('TT-1')
    expect((await ui.find({ type: 'Text', text: /Waiting \(2\)/ }))?.text).toBe('Waiting (2)')
    await ui.unmount()
  }

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  await ui.press({ key: 'up-TT-3' })
  expect(puts).toEqual([['TT-3', 'TT-2']])
  // TT-3 is now first among the waiting tasks.
  expect((await ui.find({ type: 'Text', text: /^TT-[23]$/ }))?.text).toBe('TT-3')
  await ui.unmount()
})
