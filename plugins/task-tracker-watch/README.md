# task-tracker-watch

For the Vastranand Task tracker (Admin → Tech → Task tracker).

Shows one line above the prompt in your **Task tracker chat**: the Claude Code chat where you
ran the tracker's setup prompt (Set up Claude → Copy the setup prompt). No other chat shows it.

- "● Watching your tasks" while your Claude watches your tasks.
- "○ Not watching your tasks" with a **Watch my tasks** button. One press sends
  "watch my tasks" to that chat, which starts the watch: a Yes in a task's email then starts
  the task there within a minute.

The chat becomes the plugin's home the first time its Claude starts the watch. Running the
setup prompt again in another chat moves it there. The plugin reads
`GET https://api.vastranand.com/v1/tech-tasks/me` every 30 seconds with your own token
(`$VASTRA_TT_TOKEN` or `~/.config/vastranand/tt_token`) and sends it nowhere else.

Install it, restart the app, then run the setup prompt (or say "watch my tasks") in the chat
you want to keep for your tasks.
