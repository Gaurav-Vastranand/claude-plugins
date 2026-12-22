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
