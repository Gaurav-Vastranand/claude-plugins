# whats-new-video

Makes the **What's New video** for a new feature and registers it, so the first time a person
opens that screen in the admin panel or the Vastranand One staff app, a popup plays it once.

- `skills/whats-new-video/SKILL.md`: what Claude does before a feature's PR opens: asks
  "Add this to What's New? Yes / No", makes the video, shows the preview, and registers it
  only after the person confirms.
- `generator/whats-new-video-generator.json`: **the one preferences file** (voice, pace, music,
  sounds, captions, theme, sizes, file quality). Every video is made from it, so all of them
  share one voice and one theme. Change a preference here, in a PR, and nowhere else.
- `generator/brand/`: the company's mark and wordmark, drawn on the first and last screen and in
  the footer. Their colours come from the preferences file.
- `generator/run.sh <story-folder>`: makes the video (Hindi voice, tap sounds, music, Hindi
  captions). A panel feature shows only the computer screen (1920 x 1080); an app feature only
  the phone screen (1080 x 1920). No chapters, no numbered steps.
- `generator/upload.sh`: sends the video to Core (`/v1/tech-tasks/whats-new`) with the Task
  tracker token.
- `generator/example-panel`, `generator/example-app`: two complete stories to copy from.

- `skills/vastranand-academy/SKILL.md`, `academy/academy.py`: **Vastranand Academy**, the staff's
  training video library. After any demo or training video Claude asks "Add this video to
  Vastranand Academy? Yes / No" and, on Yes, files it under its module and function. What's New
  videos are listed there by themselves.

Install:

```bash
claude plugin install whats-new-video --marketplace Gaurav-Vastranand/claude-plugins
```

The first video on a computer sets the tools up once (a Python environment and a browser, under
`~/.cache/vastranand/whats-new-video`).

The voice is **Achird**, a friendly man's voice of Google Gemini (`gemini-3.8-flash-tts`). The
whole script is spoken in one take, each line in its own tone, so the voice knows what comes
before and after; the take is then cut where its lines meet and the screen follows it.

It needs a Gemini key on the computer that makes the video, from
[aistudio.google.com/apikey](https://aistudio.google.com/apikey) (no billing = free):

```bash
generator/run.sh --keys           # a screen to put one or two keys in
generator/run.sh --keys --check   # are they saved, does Google take them
```

- One video is **one request**. The free daily limit is Google's and not published for this
  model (about 10 requests a day, people report); it starts again at midnight in California.
- With two keys, the second is asked when the first one's limit is used up.
- The keys stay in `~/.config/vastranand/` (`gemini_key`, `gemini_key_2`), readable by that user
  only. Never put one in a story, a repository, a chat or a log.
- On the free tier Google may use the script to improve its products: a script holds only
  screen instructions, never customer data.
- With billing on, a video costs about ₹1 (₹2 from 1 January 2027).
