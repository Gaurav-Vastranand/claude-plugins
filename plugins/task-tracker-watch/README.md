# task-tracker-watch

For the Vastranand Task tracker (Admin → Tech → Task tracker).

Shows one line above the prompt in your **Task tracker chat**: the Claude Code chat where you
ran the tracker's setup prompt (Set up Claude → Copy the setup prompt). No other chat shows it.

- "● Watching your tasks" while your Claude watches your tasks.
- "○ Not watching your tasks" with a **Watch my tasks** button. One press sends
  "watch my tasks" to that chat, which starts the watch: a Yes in the Task tracker then
  starts the task there within a minute.
- **Claude's queue.** Your Claude does one task at a time. The line says what it works on
  and how many tasks wait; **Queue** (or `/tasks-queue`) opens the queue beside the chat:
  the task it works on now, then the waiting ones, top first. ▲ / ▼ / **First** change the
  order; Claude takes the top one when it finishes the one it is on. A new Yes, or a
  revision you say Yes to again, joins the end. The order is kept by the Task tracker
  (`/v1/tech-tasks/claude-queue`), so it is the same everywhere.

**Your work reports itself (Work tracker).** In every chat, not only the Task tracker one: the
moment any Vastranand work starts (code, a design, an analysis, a plan), Claude records it by
itself with what kind of work it is, the screen or module and a short summary, and it appears in
the Task tracker's **Work tracker** tab under Ongoing. Claude decides whether what you ask is
Vastranand's work; the plugin gives it the `work_tracker` tool for this and reminds it beside
your messages. If Claude forgets, the first change to a file of a Vastranand repository, or a
started task, still puts the work there. `gh pr create` moves it to
Waiting for PR live; the system moves it to Testing when the PRs are live; you test it and move
it to Live work there. The line above the prompt says where it is, in the Task tracker chat only:
other chats show nothing. When Claude stops for your
answer the work shows **Needs your input**, and after a minute without one your phone gets a
notification from the staff app. **Open chat** on a work in the tracker opens its Claude chat again, on the computer it ran on:
the plugin tells the tracker the app and the folder of the chat, and when a chat starts it looks
for your older works' chats on this computer and fills theirs in (only the app and folder at the
top of the chat's file are read). Sent: Claude's title, type, area and summary of the work, the chat's id, its app and folder, repository and branch names, the task's
code, PR links, how long Claude worked, and that it waits. Never a file, a prompt, an answer or
a command. **Only Vastranand's work**: Claude records nothing else, a change in any other repository is never reported, and
while a chat works there neither its time nor its questions are.

The chat becomes the plugin's home the first time its Claude starts the watch. Running the
setup prompt again in another chat moves it there. The plugin reads
`GET https://api.vastranand.com/v1/tech-tasks/me` every 30 seconds with your own token
(`$VASTRA_TT_TOKEN` or `~/.config/vastranand/tt_token`) and sends it nowhere else.

Install it, restart the app, then run the setup prompt (or say "watch my tasks") in the chat
you want to keep for your tasks:

    /plugin install task-tracker-watch --marketplace Gaurav-Vastranand/claude-plugins

Updates: a Vastranand team account gets it from the organization's plugin library, which
updates by itself. From this repository, turn on automatic updates for the `vastranand`
marketplace (`/plugin` → Marketplaces → vastranand → auto-update; the setup prompt does it
for you). A new version loads in an open chat after `/reload-plugins`, or when the app
starts again.
