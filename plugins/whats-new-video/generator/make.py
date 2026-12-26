"""Make one What's New video from a story folder.

    python make.py <story-folder>            the whole video
    python make.py <story-folder> --dry      a fast run without recording: only checks the story
    python make.py <story-folder> --listen   also reads every spoken line back (speech to text)

A story folder holds ``story.json`` (what is said, shown and done) and ``site/index.html`` (a
stand-in of the one screen the feature is on). Everything else -- the voice, the pace, the
music, the tap sound, the captions, the colours, the size for a computer or a phone -- comes
from ``whats-new-video-generator.json`` next to this file, and from nowhere else: that is what
keeps every video in one voice and one theme. Never pass a preference on the command line or
put one in a story; change the preferences file instead.

It writes into ``<story-folder>/out/``: ``<ref>.mp4``, ``<ref>.jpg`` (poster), ``<ref>.srt``
and ``entry.json`` (what upload.sh sends to Core).
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import functools
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

HERE = os.path.dirname(os.path.abspath(__file__))
PREFS_FILE = os.path.join(HERE, "whats-new-video-generator.json")
REF = re.compile(r"^[a-z0-9][a-z0-9-]{2,79}$")
ACTS = {"click", "hl", "wait", "type", "js", "keys", "drag"}
SR = 48000
TOKEN_FILE = os.path.expanduser("~/.config/vastranand/tt_token")
AT_ONCE = 3  # lines spoken together: the calls share the same voice account
RETRY_CODES = {"SPEECH_BUSY", "VOICE_BUSY"}


class VoiceError(RuntimeError):
    """The voice could not speak a line; the message says why, in plain words."""


def fail(msg: str):
    print("STOP:", msg)
    sys.exit(2)


# ---------------------------------------------------------------- the story
def load(story_dir: str) -> tuple[dict, dict]:
    prefs = json.load(open(PREFS_FILE, encoding="utf-8"))
    path = os.path.join(story_dir, "story.json")
    if not os.path.exists(path):
        fail(f"no story.json in {story_dir}")
    story = json.load(open(path, encoding="utf-8"))
    if not os.path.exists(os.path.join(story_dir, "site", "index.html")):
        fail("no site/index.html (the stand-in screen) in the story folder")
    if not REF.match(story.get("ref", "")):
        fail('story.json "ref" must be kebab-case, e.g. 2026-12-25-receive-po-box-count')
    if story.get("platform") not in prefs["formats"]:
        fail('story.json "platform" must be "panel" (admin panel) or "app" (mobile app)')
    if not story.get("screens") or not all(isinstance(s, str) and s for s in story["screens"]):
        fail('story.json "screens" must list the screen keys the video belongs to')
    if not story.get("title"):
        fail('story.json needs a Hindi "title"')
    for part in ("intro", "beats", "outro"):
        for b in story.get(part, []):
            if not b.get("say") or not b.get("cap"):
                fail(f'every line in "{part}" needs "say" (spoken Hindi) and "cap" (caption)')
            for a in b.get("acts", []):
                if a.get("do") not in ACTS:
                    fail(f'unknown action {a.get("do")!r}; use one of {sorted(ACTS)}')
    if not story.get("beats"):
        fail('story.json needs "beats": the lines spoken while the screen is used')
    # The owner's rule: no chapters and no numbered steps in a What's New video.
    if prefs["cards"].get("chapters") or prefs["cards"].get("step_numbers"):
        fail("chapters / step numbers are off for What's New videos (preferences: cards)")
    return prefs, story


def segments(prefs: dict, story: dict) -> list[dict]:
    pace, voice = prefs["pace"], prefs["voice"]

    def beat(b: dict, card: bool) -> dict:
        say = b["say"]
        for word, spoken in voice["say_it_this_way"].items():
            say = re.sub(rf"(?<![A-Za-z]){re.escape(word)}(?![A-Za-z])", spoken, say)
        return {
            "say": say,
            "cap": b["cap"],
            "acts": [] if card else list(b.get("acts", [])),
            "pause": float(b.get("pause", pace["pause_after_line"])),
            "speed": voice["card_speed"] if card else voice["speed"],
        }

    segs = []
    if prefs["cards"]["title_card"]:
        segs.append({"card": "title", "beats": [beat(b, True) for b in story.get("intro", [])]})
    segs.append({"card": None, "beats": [beat(b, False) for b in story["beats"]]})
    if prefs["cards"]["closing_card"]:
        segs.append({"card": "closing", "beats": [beat(b, True) for b in story.get("outro", [])]})
    for i, s in enumerate(segs):
        s["i"] = i
    return segs


# ---------------------------------------------------------------- the voice
def ask_voice(text: str, name: str, speed: float) -> tuple[bytes, float]:
    """One line spoken in our voice, asked of Core with the Task tracker token (as upload.sh):
    the voice's own key stays on our server. The WAV and what it cost in rupees; the same
    words are paid for once."""
    api = os.environ.get("VASTRA_TT_API", "https://api.vastranand.com/v1/tech-tasks")
    token = os.environ.get("VASTRA_TT_TOKEN", "").strip()
    if not token and os.path.exists(TOKEN_FILE):
        token = open(TOKEN_FILE, encoding="utf-8").read().strip()
    if not token:
        raise VoiceError("no Task tracker token (see the Tech tasks section of ~/.claude/CLAUDE.md: Token first)")
    body = {"text": text, "voice": name, "speed": round(speed * 100)}
    request = urllib.request.Request(
        f"{api}/whats-new/speech",
        data=json.dumps(body).encode(),
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "User-Agent": "whats-new-video"},
    )
    for wait in (3, 8, None):  # a busy voice service, or the network: twice more
        try:
            with urllib.request.urlopen(request, timeout=120) as answer:
                clip = json.load(answer)["data"]
            with urllib.request.urlopen(clip["url"], timeout=60) as audio:  # a signed link: no token
                return audio.read(), float(clip["cost_inr"]) if clip["is_new"] else 0.0
        except urllib.error.HTTPError as exc:
            try:
                detail = json.load(exc).get("detail")
            except ValueError:
                detail = None
            said = detail if isinstance(detail, dict) else {}
            why = f'{said.get("message") or "the voice was refused"} ({said.get("code") or exc.code})'
            if exc.code < 500 and said.get("code") not in RETRY_CODES:
                raise VoiceError(why) from None
        except (OSError, ValueError, KeyError) as exc:
            why = f"no answer from the voice ({type(exc).__name__})"
        if wait is None:
            raise VoiceError(why)
        time.sleep(wait)
    raise AssertionError("unreachable")


def speak(prefs: dict, segs: list[dict], out: str) -> None:
    import io

    import numpy as np
    import soundfile as sf

    v = prefs["voice"]
    if v["engine"] != "vastranand":
        fail(f'voice engine {v["engine"]!r} is not built in (only "vastranand": our own voice, through Core)')
    os.makedirs(f"{out}/lines", exist_ok=True)
    beats = [b for s in segs for b in s["beats"]]
    new = {}
    for b in beats:
        h = hashlib.md5(f'{v["engine"]}|{v["name"]}|{b["speed"]}|{b["say"]}'.encode()).hexdigest()[:12]
        b["f"] = f"{out}/lines/{h}.wav"
        if not os.path.exists(b["f"]):
            new[b["f"]] = b

    def one(f: str, b: dict) -> float:
        audio, paid = ask_voice(b["say"], v["name"], b["speed"])
        a, sr = sf.read(io.BytesIO(audio))
        a = a if a.ndim == 1 else a.mean(axis=1)
        loud = np.where(np.abs(a) > 0.01)[0]
        if not len(loud):
            raise VoiceError(f'no sound came for "{b["say"]}"')
        # trim the silence at both ends
        a = a[max(0, loud[0] - sr // 40) : loud[-1] + sr // 10]
        sf.write(f"{f}.part", a, sr, format="WAV")  # kept at once: a later line's failure loses nothing
        os.replace(f"{f}.part", f)
        return paid

    if new:
        pool = ThreadPoolExecutor(AT_ONCE)
        try:
            cost = sum(job.result() for job in as_completed([pool.submit(one, f, b) for f, b in new.items()]))
        except VoiceError as exc:
            pool.shutdown(cancel_futures=True)  # the lines not asked yet are not asked
            fail(f"the voice could not speak: {exc}. No video was made.")
        pool.shutdown()
        print(f'voice: {len(new)} new line(s) spoken by {v["name"]}, ₹{cost:.2f}')
    for b in beats:
        d, sr = sf.read(b["f"])
        b["d"] = round(len(d) / sr, 3)


def estimate(prefs: dict, segs: list[dict]) -> float:
    cps = prefs["pace"]["typing_chars_per_second"]
    t = 0.0
    for s in segs:
        st = t
        t += 1.0 if s["card"] else 0.25
        for b in s["beats"]:
            acts = 0.0
            for a in b["acts"]:
                d = a["do"]
                acts += (
                    a.get("s", 0) if d == "wait"
                    else a.get("hold", 1.2) if d == "hl"
                    else a.get("hold", 1.6) if d == "keys"
                    else 0.6 + len(a["text"]) / a.get("cps", cps) if d == "type"
                    else a.get("s", 1.3) + 0.9 if d == "drag"
                    else 0.05 if d == "js"
                    else 1.0
                )
            t += max(b["d"], acts) + b["pause"]
        least = prefs["cards"]["title_seconds"] if s["card"] == "title" else 2.2 if s["card"] else 0
        t = max(t, st + least)
    return t + 1.2


# ---------------------------------------------------------------- the recording
def serve(story_dir: str) -> tuple[ThreadingHTTPServer, int]:
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def translate_path(self, path):
            path = path.split("?", 1)[0].split("#", 1)[0]
            if path.startswith("/story/"):
                root, rest = story_dir, path[len("/story/") :]
            else:
                root, rest = HERE, path.lstrip("/")
            full = os.path.normpath(os.path.join(root, rest))
            return full if full.startswith(os.path.abspath(root)) else os.path.join(root, "404")

    srv = ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, srv.server_address[1]


async def play(prefs: dict, story: dict, story_dir: str, total: float, record: bool, speed: float) -> dict:
    from playwright.async_api import async_playwright

    fmt = prefs["formats"][story["platform"]]
    out = os.path.join(story_dir, "out")
    frames_dir = os.path.join(out, "frames")
    srv, port = serve(story_dir)
    try:
        async with async_playwright() as p:
            browser = await p.chromium.launch(
                args=["--autoplay-policy=no-user-gesture-required", "--force-color-profile=srgb", "--font-render-hinting=none"]
            )
            page = await browser.new_page(viewport={"width": fmt["width"], "height": fmt["height"]}, device_scale_factor=1)
            msgs: list[str] = []
            page.on("console", lambda m: msgs.append(m.text) if m.type in ("error", "warning") else None)
            page.on("pageerror", lambda e: msgs.append("PAGEERROR " + str(e)))
            await page.goto(f"http://127.0.0.1:{port}/studio.html?speed={speed}", wait_until="networkidle")
            await page.evaluate("window.__ready")
            await page.wait_for_timeout(1200)
            frames: list[tuple[str, float]] = []
            cdp = None
            if record:
                shutil.rmtree(frames_dir, ignore_errors=True)
                os.makedirs(frames_dir)
                cdp = await page.context.new_cdp_session(page)

                def on_frame(ev):
                    name = f"{frames_dir}/{len(frames):06d}.jpg"
                    with open(name, "wb") as f:
                        f.write(base64.b64decode(ev["data"]))
                    frames.append((name, ev["metadata"]["timestamp"]))
                    asyncio.ensure_future(cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]}))

                cdp.on("Page.screencastFrame", on_frame)
                await cdp.send(
                    "Page.startScreencast",
                    {"format": "jpeg", "quality": 92, "maxWidth": fmt["width"], "maxHeight": fmt["height"], "everyNthFrame": 1},
                )
                await page.wait_for_timeout(800)
            await page.evaluate("window.__start(); 0")
            t0 = time.time()
            while not await page.evaluate("window.__done"):
                if time.time() - t0 > total / speed + 60:
                    fail("the run did not finish in time (a stuck action in the story?)")
                await asyncio.sleep(0.2)
            await page.wait_for_timeout(1000)
            if cdp:
                await cdp.send("Page.stopScreencast")
            t0wall = await page.evaluate("window.__t0wall") / 1000
            run = {
                "log": await page.evaluate("window.__log"),
                "errs": await page.evaluate("window.__errs"),
                "frames": [(f, ts - t0wall) for f, ts in frames],
                "console": msgs[:50],
            }
            await browser.close()
            return run
    finally:
        srv.shutdown()


# ---------------------------------------------------------------- sound and the file
def ffmpeg() -> str:
    import imageio_ffmpeg

    return imageio_ffmpeg.get_ffmpeg_exe()


def mix(prefs: dict, story: dict, story_dir: str, segs: list[dict], run: dict) -> dict:
    import numpy as np
    import soundfile as sf
    from scipy.signal import butter, resample_poly, sosfilt

    out = os.path.join(story_dir, "out")
    ref = story["ref"]
    lines = [e for e in run["log"] if e["k"] == "line"]
    beats = [b for s in segs for b in s["beats"]]
    if len(lines) != len(beats):
        fail(f"the run spoke {len(lines)} lines, the story has {len(beats)}")
    total = max(run["frames"][-1][1], max(e["t"] for e in run["log"]) + 2.0)
    n = int(total * SR)
    rng = np.random.default_rng(7)

    def lp(x, f, o=2):
        return sosfilt(butter(o, f, "low", fs=SR, output="sos"), x)

    def hp(x, f, o=2):
        return sosfilt(butter(o, f, "high", fs=SR, output="sos"), x)

    def bp(x, a, b, o=2):
        return sosfilt(butter(o, [a, b], "band", fs=SR, output="sos"), x)

    def put(buf, x, t, g=1.0):
        i = int(t * SR)
        j = min(len(buf), i + len(x))
        if 0 <= i < len(buf) and j > i:
            buf[i:j] += x[: j - i] * g

    def env(m, a=0.002, d=0.05):
        t = np.arange(m) / SR
        return np.minimum(1, t / a) * np.exp(-t / d)

    # ---- the voice: each line laid exactly where the recorded run started its actions
    voice = np.zeros(n)
    for e in lines:
        a, sr = sf.read(os.path.join(story_dir, e["f"]))
        a = resample_poly(a, SR, sr) if sr != SR else a
        a = a / (np.max(np.abs(a)) + 1e-9) * prefs["voice"]["level"]
        put(voice, a, e["t"] + 0.04)

    # ---- the sounds
    def tap():
        m = int(0.05 * SR)
        t = np.arange(m) / SR
        tone = np.sin(2 * np.pi * 1900 * t) * env(m, 0.0005, 0.006) + 0.6 * np.sin(2 * np.pi * 900 * t) * env(m, 0.0005, 0.012)
        return 0.5 * tone + 0.35 * bp(rng.standard_normal(m), 2500, 9000) * env(m, 0.0003, 0.004)

    def key():
        m = int(0.03 * SR)
        f = rng.uniform(2600, 3600)
        return 0.22 * bp(rng.standard_normal(m), f * 0.7, f * 1.3) * env(m, 0.0003, 0.005)

    def pop():
        m = int(0.12 * SR)
        t = np.arange(m) / SR
        f = 700 + 600 * (t / t[-1])
        return 0.16 * np.sin(2 * np.pi * np.cumsum(f) / SR) * env(m, 0.004, 0.035)

    def whoosh():
        m = int(1.1 * SR)
        x = rng.standard_normal(m)
        t = np.arange(m) / m
        o = np.zeros(m)
        for i in range(0, m, 2048):
            c = 300 + 4200 * np.sin(np.pi * t[i]) ** 2
            o[i : i + 2048] = bp(x[i : i + 2048], c * 0.6, min(c * 1.6, 20000))
        return 0.32 * o * np.sin(np.pi * t) ** 2

    def ding():
        m = int(0.9 * SR)
        t = np.arange(m) / SR
        s = sum(a * np.sin(2 * np.pi * f * t) * np.exp(-t / d) for f, a, d in [(1318.5, 0.5, 0.35), (1975.5, 0.3, 0.25), (2637, 0.12, 0.15)])
        s2 = np.zeros(m)
        k = int(0.09 * SR)
        s2[k:] = sum(a * np.sin(2 * np.pi * f * t[: m - k]) * np.exp(-t[: m - k] / d) for f, a, d in [(1760, 0.45, 0.35), (2637, 0.25, 0.25)])
        return 0.22 * (s + s2) * np.minimum(1, t / 0.003)

    make = {"tap": tap, "key": key, "pop": pop, "whoosh": whoosh, "ding": ding}
    sfx = np.zeros(n)
    for e in run["log"]:
        if e["k"] in make and prefs["sounds"].get(e["k"], 0) > 0:
            put(sfx, make[e["k"]](), e["t"], prefs["sounds"][e["k"]])

    # ---- the music (made here, so no licence is needed)
    mu = prefs["music"]
    music = np.zeros(n)
    if mu["play"]:
        beat = 60 / mu["bpm"]
        bar = 4 * beat
        note = lambda m: 440 * 2 ** ((m - 69) / 12)  # noqa: E731
        mt = np.arange(int(bar * SR)) / SR

        def pad_bar(ch):
            x = np.zeros(len(mt))
            for m in ch[1:]:
                for dt in (-0.12, 0.12):
                    x += 2 * ((note(m) * 2 ** (dt / 12) * mt) % 1) - 1
            return lp(x, 1400, 2) * 0.05 * np.minimum(1, mt / 0.6) * np.minimum(1, (bar - mt) / 0.5)

        def pluck(f, dur=0.5):
            m = int(dur * SR)
            t = np.arange(m) / SR
            return (np.sin(2 * np.pi * f * t) + 0.35 * np.sin(4 * np.pi * f * t) + 0.12 * np.sin(6 * np.pi * f * t)) * np.exp(-t / 0.16) * np.minimum(1, t / 0.003)

        def bass(f, dur):
            m = int(dur * SR)
            t = np.arange(m) / SR
            return (np.sin(2 * np.pi * f * t) + 0.2 * np.sin(4 * np.pi * f * t)) * np.minimum(1, t / 0.01) * np.exp(-t / 0.9)

        def kick():
            m = int(0.35 * SR)
            t = np.arange(m) / SR
            f = 50 + 90 * np.exp(-t / 0.03)
            return np.sin(2 * np.pi * np.cumsum(f) / SR) * np.exp(-t / 0.12)

        def hat():
            m = int(0.06 * SR)
            return hp(rng.standard_normal(m), 7000) * env(m, 0.0005, 0.012)

        arp = [1, 2, 3, 4, 3, 2, 4, 3]
        chords = mu["chords"]
        for b in range(int(total / bar) + 1):
            t0 = b * bar
            ch = chords[b % len(chords)]
            put(music, pad_bar(ch), t0, 1.0)
            put(music, bass(note(ch[0]), bar * 0.48), t0, 0.22)
            put(music, bass(note(ch[0]), bar * 0.48), t0 + 2 * beat, 0.16)
            if b >= 1:
                for k in range(8):
                    put(music, pluck(note(ch[arp[k]] + 12)), t0 + k * beat / 2, 0.075 if k % 2 == 0 else 0.055)
            if b >= 2 and (b // 8) % 4 != 3:
                for k in (0, 2):
                    put(music, kick(), t0 + k * beat, mu["kick"])
                for k in range(8):
                    if k % 2:
                        put(music, hat(), t0 + k * beat / 2, mu["hat"])
        d = int(beat * 0.75 * SR)
        echo = np.zeros_like(music)
        echo[d:] = music[:-d] * 0.22
        music = music + lp(echo, 3000)
        music /= np.max(np.abs(music)) + 1e-9
        fade = np.ones(n)
        tail, lead = int(min(3, total / 4) * SR), int(0.8 * SR)
        fade[-tail:] = np.linspace(1, 0, tail)
        fade[:lead] = np.linspace(0, 1, lead)
        music *= fade

    stereo = lambda x: np.stack([x, x], 1).astype(np.float32)  # noqa: E731
    for name, track in (("voice", voice), ("sfx", sfx), ("music", music)):
        sf.write(f"{out}/{name}.wav", stereo(track), SR)

    # ---- captions file
    def stamp(x):
        return f"{int(x // 3600):02d}:{int(x % 3600 // 60):02d}:{int(x % 60):02d},{int((x % 1) * 1000):03d}"

    srt = []
    for k, (e, b) in enumerate(zip(lines, beats), 1):
        text = re.sub(r"<[^>]+>", "", b["cap"]).replace("&amp;", "&").replace("&nbsp;", " ")
        srt.append(f"{k}\n{stamp(e['t'])} --> {stamp(e['t'] + b['d'] + 0.5)}\n{text}\n")
    open(f"{out}/{ref}.srt", "w", encoding="utf-8").write("\n".join(srt))

    # ---- frames -> the file
    fr = [x for x in run["frames"] if x[1] > -0.5]
    listing = ["ffconcat version 1.0"]
    for i, (f, t) in enumerate(fr):
        nxt = fr[i + 1][1] if i + 1 < len(fr) else t + 0.5
        listing += [f"file '{f}'", f"duration {max(0.001, nxt - max(t if i else 0.0, 0)):.4f}"]
    listing.append(f"file '{fr[-1][0]}'")
    open(f"{out}/frames.txt", "w").write("\n".join(listing))

    fp = prefs["file"]
    duck = "[m][vsc]sidechaincompress=threshold=0.02:ratio=8:attack=40:release=600[md];" if mu["duck_under_voice"] else "[m]anull[md];[vsc]anullsink;"
    graph = (
        "[0:a]highpass=f=70,equalizer=f=3200:t=q:w=1.2:g=2.5,acompressor=threshold=-18dB:ratio=3:attack=8:release=180:makeup=2,asplit=2[v][vsc];"
        f"[2:a]volume={mu['level']}[m];" + duck + "[1:a]volume=0.9[s];[v][md][s]amix=inputs=3:normalize=0:duration=first,loudnorm=I=-15:TP=-1.5:LRA=9[a]"
    )
    mp4 = f"{out}/{ref}.mp4"
    ff = ffmpeg()
    subprocess.run(
        [ff, "-y", "-i", f"{out}/voice.wav", "-i", f"{out}/sfx.wav", "-i", f"{out}/music.wav", "-f", "concat", "-safe", "0", "-i", f"{out}/frames.txt",
         "-filter_complex", graph, "-map", "3:v", "-map", "[a]",
         "-vf", f"fps={fp['fps']},scale=in_range=pc:out_range=tv,format=yuv420p", "-pix_fmt", "yuv420p",
         "-color_range", "tv", "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709",
         "-c:v", "libx264", "-profile:v", "high", "-preset", "slow", "-crf", str(fp["quality_crf"]), "-tune", "animation",
         "-c:a", "aac", "-b:a", f"{fp['audio_kbps']}k", "-ar", "48000", "-movflags", "+faststart", "-t", f"{total:.2f}", mp4],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE,
    )
    poster = f"{out}/{ref}.jpg"
    subprocess.run([ff, "-y", "-v", "error", "-ss", "2.2", "-i", mp4, "-frames:v", "1", "-q:v", "3", poster], check=True)
    size = os.path.getsize(mp4)
    entry = {
        "ref": ref, "platform": story["platform"], "screens": story["screens"], "title": story["title"],
        "summary": story.get("summary", ""), "duration_seconds": int(round(total)), "size_bytes": size,
        "video": f"{ref}.mp4", "poster": f"{ref}.jpg", "preferences_version": prefs["preferences_version"],
    }
    json.dump(entry, open(f"{out}/entry.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for junk in ("voice.wav", "sfx.wav", "music.wav", "frames.txt"):
        os.remove(f"{out}/{junk}")
    shutil.rmtree(f"{out}/frames", ignore_errors=True)
    return {"mp4": mp4, "poster": poster, "seconds": total, "mb": size / 1e6, "fps": len(fr) / max(0.1, fr[-1][1] - fr[0][1])}


def listen(story_dir: str, segs: list[dict]) -> None:
    """Reads each spoken line back, so a word the voice says wrongly is caught before anyone hears it."""
    import numpy as np
    import soundfile as sf
    from faster_whisper import WhisperModel

    model = WhisperModel("small", device="cpu", compute_type="int8")
    for s in segs:
        for b in s["beats"]:
            d, sr = sf.read(os.path.join(story_dir, b["f"]), dtype="float32")
            m = int(len(d) * 16000 / sr)
            a = np.interp(np.linspace(0, len(d) - 1, m), np.arange(len(d)), d).astype("float32")
            heard = " ".join(x.text for x in model.transcribe(a, language="hi", beam_size=5)[0])
            print(f"  said : {b['say']}\n  heard: {heard.strip()}\n")


def main() -> None:
    ap = argparse.ArgumentParser(description="Make one What's New video (preferences: whats-new-video-generator.json)")
    ap.add_argument("story")
    ap.add_argument("--dry", action="store_true", help="fast run, no recording: checks the story only")
    ap.add_argument("--listen", action="store_true", help="read each spoken line back with speech to text")
    args = ap.parse_args()
    story_dir = os.path.abspath(args.story)
    prefs, story = load(story_dir)
    out = os.path.join(story_dir, "out")
    os.makedirs(out, exist_ok=True)
    segs = segments(prefs, story)
    cwd = os.getcwd()
    os.chdir(story_dir)
    try:
        speak(prefs, segs, "out")
    finally:
        os.chdir(cwd)
    total = estimate(prefs, segs)
    plan = {
        "platform": story["platform"], "prefs": prefs, "segs": segs, "total": round(total, 2),
        "story": {"title": story["title"], "summary": story.get("summary", ""), "where": story.get("where", "")},
    }
    json.dump(plan, open(f"{out}/plan.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    if args.listen:
        listen(story_dir, segs)
    run = asyncio.run(play(prefs, story, story_dir, total, record=not args.dry, speed=8 if args.dry else 1))
    problems = run["errs"] + [m for m in run["console"] if "PAGEERROR" in m]
    for p in problems:
        if not (args.dry and p.startswith("over ")):
            print("PROBLEM:", p)
    pace = prefs["pace"]
    if args.dry:
        # at 8x speed the "ran over its line" timings mean nothing: only missing buttons and errors count
        real = [p for p in problems if not p.startswith("over ")]
        print(f"dry run: about {total:.0f} s, {sum(len(s['beats']) for s in segs)} lines, {len(real)} problem(s)")
        sys.exit(1 if real else 0)
    # a second pass with the measured length, so the progress bar ends with the video
    measured = max(e["t"] for e in run["log"]) + 1.2
    if abs(measured - total) > 1.0:
        plan["total"] = round(measured, 2)
        json.dump(plan, open(f"{out}/plan.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        run = asyncio.run(play(prefs, story, story_dir, measured, record=True, speed=1))
        problems = run["errs"] + [m for m in run["console"] if "PAGEERROR" in m]
    made = mix(prefs, story, story_dir, segs, run)
    print(f"made {made['mp4']}: {made['seconds']:.0f} s, {made['mb']:.1f} MB, {made['fps']:.0f} frames a second, poster {made['poster']}")
    if made["seconds"] > pace["longest_seconds"]:
        print(f"TOO LONG: {made['seconds']:.0f} s; the preferences allow {pace['longest_seconds']} s. Say less.")
    if made["seconds"] < pace["shortest_seconds"]:
        print(f"VERY SHORT: {made['seconds']:.0f} s; the preferences ask for at least {pace['shortest_seconds']} s.")
    if made["mb"] > prefs["file"]["largest_mb"]:
        print(f"TOO BIG: {made['mb']:.1f} MB; the preferences allow {prefs['file']['largest_mb']} MB.")
    if any(not p.startswith("over ") for p in problems):
        print("The video has problems above (a button the story names was not on the stand-in screen). Fix the story and make it again.")
        sys.exit(1)


if __name__ == "__main__":
    main()
