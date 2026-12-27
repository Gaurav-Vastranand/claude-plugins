---
name: whats-new-video
description: Vastranand What's New. Use before opening a PR for a new feature (a new screen, button, option, menu or function) in the admin panel (vastranand-vue) or the staff mobile app (Vastranand-adminapp): ask "Add this to What's New? Yes / No", and on Yes make its short Hindi video with the shared generator (one voice, one theme, from one preferences file), show the preview, and only after the person confirms it register it so each person sees it once on that screen. Also use when asked to make, remake, preview, withdraw or make live a What's New video, or to change the videos' voice, music, pace or theme.
---

# What's New video

When a new feature ships, the first time a person opens its screen a "What's New" popup plays a
short Hindi video about it, once per person. Several videos for one screen play one after
another, as stories. This skill makes that video and registers it.

The generator is the `generator/` folder two levels above this file
(`<this skill's base directory>/../../generator`). Call that folder `GEN` below.

## The one preferences file

`GEN/whats-new-video-generator.json` holds **every** preference: the voice, how
words are said, the pace and the longest length, captions, the tap and other sounds, the
music, the colours and fonts, the brand lines, the cards, the two sizes (computer / phone) and
the file quality. `make.py` reads it on every run and takes nothing from anywhere else.

- Never pass or hard-code a preference in a story, on a command line or in a copy of the
  generator. Never copy the generator and edit the copy.
- When the person asks to change how the videos sound or look ("slower voice", "no music",
  "bigger captions"), change **that file** in the `Gaurav-Vastranand/claude-plugins`
  repository (raise `preferences_version`, set `updated`), show them a sample made with it, and
  open a PR on their Yes. Every later video, from every developer, then uses it.
- Videos already made are not remade unless they ask.

## 1. Ask, every time

Before the PR of a **new feature** opens (in the "show me what you will put in the PR" step of
a Task tracker task, or before any `gh pr create` for other work), ask in the language the
person writes in, exactly this choice:

> Add this to What's New? Yes / No

- Ask for a new screen, button, option, menu or function people will use. Do not ask for a bug
  fix, a refactor, a text change or backend-only work nobody sees.
- **No:** open the PR as usual, and say in one line that no What's New video was made.
- **Yes:** a video is compulsory. Never register a What's New entry without a video, and never
  replace the video with text or screenshots. If the video cannot be made, stop and say why;
  do not open the PR as if it had one.

## 2. Which video

- **Platform by repository:** `vastranand-vue` → `"platform": "panel"` (the computer screen
  only). `Vastranand-adminapp` → `"platform": "app"` (the phone screen only). A feature in both
  gets two videos, one per platform. Never show a phone in a panel video or a computer in an
  app video.
- **Screen keys** (`"screens"`, where the popup opens):
  - panel: the Vue route name(s) of the screen (`src/features/admin/**/routes.ts`), e.g.
    `admin-tech-task-tracker`.
  - app: the `CurrentScreen` pattern(s) (`lib/core/router/app_router.dart`,
    `lib/core/activity/current_screen.dart`), e.g. `/task-tracker` or
    `/po-fulfillment/branch-po/:branchId`. A key ending in `*` covers everything that starts
    with it (`/po-fulfillment/branch-po*`).
- **One video per PR per screen.** Two or three features for the same screen in this same PR
  go in **one** video. Another developer's PR for the same screen has its own video: the popup
  shows them as stories, one by one. `GEN/upload.sh list <screen key>` shows what exists.
- **An app video follows the phone** (owner, 26 Dec 2026). A patch or release reaches each
  phone on its own day, so the video shows only on a phone that already has the feature:
  - The feature is in the app's code (the usual case): in the feature's own PR, add the `ref`
    as the last line of the list in the app's `lib/features/whats_new/whats_new_features.dart`.
    Without it nobody ever gets the video; a test in the app checks it.
  - Only the server changed and people see it in the app they already have: put
    `"needs_app_update": false` in `story.json`, and do not add the `ref` to that list. Every
    phone then gets it once the server's PRs are on `main`.
- **`ref`**: `<yyyy-mm-dd>-<screen>-<feature>` in kebab-case, e.g.
  `2026-12-25-receive-po-box-count`. Never reuse one.

## 3. Write the story

In the feature's repository, on the feature branch, make `whats-new/<ref>/` with:

- `story.json`: what is said, shown and done (shape below; `GEN/example-panel` and
  `GEN/example-app` are complete working stories).
- `site/index.html` (plus its own css / js if needed): a **stand-in of the real screen**, drawn
  from the feature's own code so labels, colours and layout match what people will see. Draw it
  at the screen size in the preferences (`formats`: panel 1280 x 634, app 390 x 640). Made-up
  data only: never a real customer's name, phone, address or order.
- `.gitignore` containing `out/`.

```json
{
  "ref": "2026-12-25-receive-po-box-count",
  "platform": "app",
  "screens": ["/po-fulfillment/branch-po*"],
  "where": "Vastranand One · Receive PO",
  "title": "Receive PO में box की गिनती",
  "summary": "अब हर box के pieces अलग दिखते हैं",
  "intro": [{"say": "नमस्ते! <short pause> रिसीव पी-ओ में एक नई सुविधा आई है। <long pause>", "tone": "warm and friendly, a little excited", "cap": "नमस्ते! <b>Receive PO</b> में एक नई सुविधा आई है।"}],
  "beats": [
    {"say": "…", "tone": "pleased, sharing good news", "cap": "…", "acts": [{"do": "hl", "sel": "#count", "label": "नया", "hold": 2.0}]},
    {"say": "…", "tone": "clear, friendly, explaining", "cap": "…", "acts": [{"do": "click", "sel": "#save"}]}
  ],
  "outro": [{"say": "तो याद रखिए, … <short pause> धन्यवाद!", "tone": "confident and warm, closing", "cap": "याद रखिए: … धन्यवाद!"}]
}
```

Rules of a story:

- **Language:** `say` is the spoken Hindi, written in Devanagari the way it should sound,
  English words too ("क्रिएट टास्क दबाइए"). `cap` is the caption:
  Hindi, with the words the person sees on the screen kept in English inside `<b>…</b>`.
  `title` and `summary` are Hindi (they also show in the popup).
- **It must sound like a colleague talking** (owner, 26 Dec 2026: the first videos sounded
  put on). Read each `say` aloud before you keep it:
  - Whole, ordinary sentences, as one person explains something to another. Not "वेयरहाउस की
    लिस्ट भी, अब स्टोर जैसी, लाइव है।" but "वेयरहाउस की लिस्ट भी अब स्टोर की तरह लाइव रहती है।"
  - A comma only where a person really pauses; never one after every few words.
  - Say what it means for them ("अब राउंड बंद करने की ज़रूरत नहीं है"), not a slogan, a
    headline or an advertisement. At most one exclamation mark, on the greeting.
  - The voice is a man's: "मैं दिखाता हूँ", never "दिखाती हूँ".
- **Direct the voice** (owner, 26 Dec 2026: where to stop, where to be excited, where to go
  slow). Gemini speaks the whole script in one take and follows your directions, so first read
  the whole script as one talk, decide what each line is *for*, then give it:
  - `tone`: how that line is said, in 2 to 6 English words. Good news: "pleased, sharing good
    news". A tap to make: "clear, friendly, explaining". A number, a rule or a warning: "slower,
    careful explaining". The last line: "confident and warm, closing". Give neighbours that do
    the same job the same words, and change the tone only where the meaning changes; a tone
    never names an age, a sex or an accent.
  - `<short pause>` after a greeting, before the point, or between "do this" and "this
    happens"; `<long pause>` at the end of a line that closes a topic. No other mark is allowed,
    and most lines need none: the voice pauses between lines by itself.
- **Simple and short:** one line = one thing the person does or sees. Between the shortest and
  longest length in the preferences. Start with one line saying what is new, end with one line
  that repeats the one thing to remember, then thanks.
- **No chapters, no "step 1 / step 2", no table of contents.** Only the title card, the screen,
  and the closing card.
- **Actions** (`acts`, done while the line is spoken): `click` (`sel`), `hl` highlight
  (`sel`, `label`, `hold` seconds), `type` (`sel`, `text`), `wait` (`s`), `js` (`code`, run in
  the stand-in), `keys` (`win`, `mac`, `code`; panel only), `drag` (`sel`, `a`, `b` as
  fractions of the element). A tap sound, the pointer (cursor on the computer, fingertip on the
  phone) and the highlight come by themselves. The stand-in may call
  `parent.__snd('ding')` or `parent.__snd('pop')` for a sound.
- Which voice, the music, the colours and the sizes are preferences: never in the story. Only
  `tone` and the pauses are the script's own.

## 4. Make it

```bash
GEN/run.sh whats-new/<ref> --dry      # fast check: every button the story names is on the stand-in
GEN/run.sh whats-new/<ref>            # the video: whats-new/<ref>/out/<ref>.mp4 (+ .jpg poster, .srt, entry.json)
GEN/run.sh whats-new/<ref> --listen   # optional: reads each spoken line back, to catch a word said wrongly
GEN/run.sh whats-new/<ref> --new-take # the same words spoken again, when a line came out wrong
GEN/run.sh --keys                     # the screen where the person puts their Gemini key(s)
```

The first run on a computer sets the tools up once (a few minutes). **Every take is one request
of a small free daily limit** (about 10): finish all the words, tones and pauses before the first
run; a run with nothing changed in them asks nothing. Any change to them is a new take of the
whole script, and every line may then sound a little different.

- `no Gemini key on this computer yet`: run `GEN/run.sh --keys` for the person; they make the key
  at aistudio.google.com/apikey and put it in that screen themselves. Never ask for a key in the
  chat, never read or print the key files.
- `limit used up`: with a second key saved it is asked by itself. When both are used up, tell the
  person when it starts again; never use another voice instead.
- `CHECK THE VOICE`: run with `--listen`, and make a new take if a line was not said.

Fix every `PROBLEM:` line
that is not an `over …` timing note, and anything `TOO LONG` / `TOO BIG`, then make it again.
Look at a few frames of the result yourself before showing it.

## 5. Preview, then confirm

Show the video to the person **right there** in the chat (send the `.mp4` file; say its
length) and ask:

> Is this video right? Yes / tell me what to change

On a change, edit the story (or, if it is about voice, music, pace or look for all videos, the
preferences file as above), make it again and show it again. Go on only on a clear Yes.

## 6. With the PR

Only after that Yes:

1. `GEN/upload.sh send whats-new/<ref>`: Core keeps the video as **waiting**; nobody sees it
   yet. (Uses the Task tracker token, as the Tech tasks section of `~/.claude/CLAUDE.md` says.)
2. Commit `whats-new/<ref>/` (the story and stand-in, not `out/`) with the feature, so the PR
   carries the video's script.
3. In the "what I will put in the PR" summary, list the video: its ref, platform, screens and
   length.
4. After the PR opens: `GEN/upload.sh prs <ref> <PR link> [<other linked PR links>…]`, and add
   to the PR description: `What's New video: <ref> (waiting; shown once the feature is live)`.

## 7. Going live

- A **panel** video, and an **app** video with `"needs_app_update": false`, goes live by itself
  once every PR named for it is on `main`. (While the Task tracker has no GitHub read token
  saved, it waits: when the person says the feature is live, run `GEN/upload.sh live <ref>`.)
- Every other **app** video goes live by itself with the first phone that has the feature, and
  each person has 3 days from when it reached their phone. Never run `live` for it; Core
  refuses it. The server's PRs of the feature must be live before the patch goes out.
- A wrong or outdated video: `GEN/upload.sh off <ref>` on the person's Yes.
- The popup shows a video for a few days. **Vastranand Academy** (Training in the panel, a tile in
  the app) keeps it for life: it is listed there by itself when it is registered, and staff see it
  there from the moment it is live. Say so in one line; there is nothing to ask or do.

Never merge a PR to make a video go live.
