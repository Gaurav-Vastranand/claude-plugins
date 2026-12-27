---
name: vastranand-academy
description: Vastranand Academy, the staff's training video library (admin panel → Training, and its tile in the Vastranand One app). Use every time a demo, training, tutorial or how-to video of any Vastranand module or feature is finished, to ask "Add this video to Vastranand Academy? Yes / No"; and whenever the person says to add a video to the video library or the Academy, to move, retitle, remake or remove one, or asks what the library has. What's New videos go in by themselves.
---

# Vastranand Academy

The library where staff learn: new people are trained with it and anyone who is stuck looks a
thing up. Every video is filed under a module and a function, each person sees only the videos
of the modules and features they were given, and a video is kept for life.

The tool is `<this skill's base directory>/../../academy/academy.py` (`python3 academy.py`, it
explains itself). It uses the Task tracker token, as the Tech tasks section of
`~/.claude/CLAUDE.md` says; never print the token.

## What's New videos: nothing to do

A What's New video saves and lists itself the moment it is registered, and staff see it as soon
as its feature is live. Never ask about it and never add it here.

## A demo video: ask, every time

When a demo, training or how-to video you made (or were given) is right in the person's eyes,
ask in the language they write in, exactly this choice, without being told to:

> Add this video to Vastranand Academy? Yes / No

- **Yes:** add it (below).
- **No:** say in one line that it was not added, and that they can say "add this to the video
  library" any time.
- **"Add this to the video library"** (or the Academy) at any time is the Yes itself: do not ask
  again, add it.

## Add it: you choose the place

Do not ask the person where it goes. Work it out, save it, then tell them.

1. **Screens.** What the video shows decides who sees it, so be exact. Panel: the Vue route
   names (`src/features/admin/**/routes.ts`), e.g. `admin-hr-payroll`. App: the screen
   patterns (`lib/core/router/app_router.dart`), e.g. `/task-tracker*`. The main one first.
2. **Place.** Leave `module` and `function` out and Core files it by the screens and the title.
   Only when that would be wrong, choose both from `academy.py places` and give the `reason` in one
   Hindi sentence. A video about several functions of a module goes under "How it works".
3. **Words.** Hindi, with the words people see on the screen in English.
   - `title`: what the person will be able to do ("Payroll कैसे चलाएँ"), at most 160 letters.
     Never a file name, a date or "demo video".
   - `description`: 1 to 3 short sentences on what it shows, step by step.
   - `keywords`: what someone who is stuck would type, in English, Hindi and Hinglish
     ("salary", "वेतन", "tankhwah"), 5 to 12.
   - `moments`: 4 to 12 places to jump to, `at` in seconds, from the script or the `.srt`.
4. **Files.** The `.mp4`; a lighter `small` copy for phones (720p) when the video is over about
   15 MB; a `poster` .jpg of a frame that says what it is about; `captions`, the `.srt`, always
   when there is one (the search looks in what is said). `captions_in_picture` is true when the
   captions are drawn in the video.
5. **When staff see it.** `"live": true` when the feature is already out. Otherwise the panel
   feature's `pr_urls` (it shows by itself once they are on `main`), or nothing for an app feature:
   run `academy.py live <ref>` when the person says the patch or release is out.
6. `ref`: `<yyyy-mm-dd>-<module>-<what>` in kebab-case. Then `academy.py add listing.json`.

Tell the person in one line where it was saved, that staff with that module see it (or when they
will), and that they can say another place if it is wrong. A place they name:
`academy.py change <ref> change.json` with `{"module": "...", "function": "..."}`.

## Later

- **Remade video:** `add` again with the **same ref** and the new file. The old one stays in its
  history; what people saved, watched and were asked to watch stays with it.
- **Take one out:** `academy.py off <ref>`, only on the person's clear Yes. Its files are kept.
- Never put in a video that shows a real customer's name, phone, address or order.
- If Core refuses, tell the person its message as it is.
