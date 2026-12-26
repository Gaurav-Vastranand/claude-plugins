# whats-new-video

Makes the **What's New video** for a new feature and registers it, so the first time a person
opens that screen in the admin panel or the Vastranand One staff app, a popup plays it once.

- `skills/whats-new-video/SKILL.md`: what Claude does before a feature's PR opens: asks
  "Add this to What's New? Yes / No", makes the video, shows the preview, and registers it
  only after the person confirms.
- `generator/whats-new-video-generator.json`: **the one preferences file** (voice, pace, music,
  sounds, captions, theme, sizes, file quality). Every video is made from it, so all of them
  share one voice and one theme. Change a preference here, in a PR, and nowhere else.
- `generator/run.sh <story-folder>`: makes the video (Hindi voice, tap sounds, music, Hindi
  captions). A panel feature shows only the computer screen (1920 x 1080); an app feature only
  the phone screen (1080 x 1920). No chapters, no numbered steps.
- `generator/upload.sh`: sends the video to Core (`/v1/tech-tasks/whats-new`) with the Task
  tracker token.
- `generator/example-panel`, `generator/example-app`: two complete stories to copy from.

Install:

```bash
claude plugin install whats-new-video --marketplace Gaurav-Vastranand/claude-plugins
```

The first video on a computer sets the tools up once (a Python environment and a browser, under
`~/.cache/vastranand/whats-new-video`).

The voice is **Ankit's**, the one our calls use. Its key is never on a developer's computer: the
generator asks Core (`POST /v1/tech-tasks/whats-new/speech`) with the Task tracker token. A video
costs about ₹1; the same line is paid for once.
