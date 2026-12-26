# Vastranand Claude Code plugins

Claude Code plugins for the Vastranand team. Any Claude account (the Vastranand organization's
or a personal one) can install them.

## task-tracker-watch

The **Watch my tasks** button for the Task tracker (Admin → Tech → Task tracker). The
tracker's setup prompt (Set up Claude → Copy the setup prompt) installs it after asking. By
hand:

```bash
claude plugin install task-tracker-watch --marketplace Gaurav-Vastranand/claude-plugins
```

In a terminal session: `/plugin install task-tracker-watch --marketplace Gaurav-Vastranand/claude-plugins`.
In the Claude desktop app: + next to the prompt box → Plugins → Add marketplace
`Gaurav-Vastranand/claude-plugins` → Add plugin.

Update: `claude plugin update task-tracker-watch`. See `plugins/task-tracker-watch/README.md`.

## whats-new-video

Makes the short Hindi **What's New video** for a new feature before its PR opens (after asking
"Add this to What's New? Yes / No"), from one shared preferences file, and registers it with
Core so each person sees it once on that screen. By hand:

```bash
claude plugin install whats-new-video --marketplace Gaurav-Vastranand/claude-plugins
```

It also carries **Vastranand Academy**, the staff's training video library: after a demo or
training video Claude asks whether to add it, chooses its module and function, and saves it.

See `plugins/whats-new-video/README.md`.
