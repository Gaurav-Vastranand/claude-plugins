// Where a chat opens again: the app it runs in and the folder it was started in. The Task
// tracker's Open chat button needs both (VS Code finds a chat only in its own folder).
//
// A chat is a file on this computer, <Claude's folder>/projects/<its folder's name>/<id>.jsonl.
// For a work from before, the app and the folder are read from the top of that file; nothing
// else in it is kept, sent or shown.
import type { EngineInterface } from 'claude-code'

export type ChatPlace = { session: string; app: string; folder?: string }

const HEAD_BYTES = 2 * 1024 * 1024

export async function homeOf($: EngineInterface): Promise<string | undefined> {
  return (await $.env.get('HOME')) || (await $.env.get('USERPROFILE'))
}

/** On another machine than the person's screen (SSH, WSL) a link to the folder opens nothing. */
async function isRemote($: EngineInterface): Promise<boolean> {
  return !!((await $.env.get('WSL_DISTRO_NAME')) || (await $.env.get('SSH_CONNECTION')))
}

/** This chat's app, as Claude Code names it, and its folder. */
export async function thisChat($: EngineInterface): Promise<{ app?: string; folder?: string }> {
  try {
    const app = await $.env.get('CLAUDE_CODE_ENTRYPOINT')
    if (!app) return {}
    return (await isRemote($)) ? { app } : { app, folder: await $.session.root() }
  } catch {
    return {} // the work is reported without it
  }
}

/** How Claude Code names a folder's own folder of chats. */
const folderName = (path: string): string => path.replace(/[^a-zA-Z0-9]/g, '-')

const values = (head: string, key: string): string[] =>
  [...head.matchAll(new RegExp(`"${key}":("(?:[^"\\\\]|\\\\.)*")`, 'g'))].flatMap(m => {
    try {
      return [JSON.parse(m[1] ?? '') as string]
    } catch {
      return []
    }
  })

/** The app and the folder in the top of a chat's file. `dir`: the name of the folder it is kept
 * in, which tells the chat's own folder from one it only worked in for a while. */
export const placeIn = (head: string, dir: string): { app?: string; folder?: string } => {
  const folders = values(head, 'cwd')
  const folder = folders.find(f => folderName(f) === dir) ?? folders[0]
  const app = values(head, 'entrypoint')[0]
  return { ...(app ? { app } : {}), ...(folder ? { folder } : {}) }
}

/** Those of these chats that are on this computer, and where each opens. */
export async function findChats($: EngineInterface, sessions: readonly string[]): Promise<ChatPlace[]> {
  const base = (await $.env.get('CLAUDE_CONFIG_DIR')) || `${await homeOf($)}/.claude`
  const wanted = new Set(sessions)
  if (!wanted.size) return []
  const remote = await isRemote($)
  const found: ChatPlace[] = []
  for (const dir of await $.fs.list(`${base}/projects`).catch(() => [])) {
    if (!wanted.size) break
    if (dir.kind !== 'dir') continue
    const at = `${base}/projects/${dir.name}`
    for (const file of await $.fs.list(at).catch(() => [])) {
      const session = file.name.endsWith('.jsonl') ? file.name.slice(0, -6) : ''
      if (!wanted.has(session)) continue
      const head = await $.fs.read(`${at}/${file.name}`, { length: HEAD_BYTES }).catch(() => '')
      const { app, folder } = placeIn(head, dir.name)
      if (!app) continue
      wanted.delete(session)
      found.push({ session, app, ...(folder && !remote ? { folder } : {}) })
    }
  }
  return found
}
