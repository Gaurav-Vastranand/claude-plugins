"""The voice of a What's New video: Google Gemini speaks the whole script in ONE take.

Lines spoken one by one all came out in the same tune with the same pause after each. So the
whole script goes in one request, each line with its own tone, and the take is then cut where
its lines meet. The pauses the voice made stay as they are, and the screen follows them.

The model and the voice come from the preferences file. The keys come from keys.py (up to two;
when the first one's limit is used up the second is asked).
"""

from __future__ import annotations

import base64
import hashlib
import io
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.request

import keys

API = "https://generativelanguage.googleapis.com/v1beta/interactions"
PAUSES = ("<short pause>", "<long pause>")  # the only marks a spoken line may carry
HEARD_ENOUGH = 50  # percent of the script the speech-to-text must recognise in the take


class VoiceError(RuntimeError):
    """The voice could not speak the script; the message says why, in plain words."""


def plain(text: str) -> str:
    """A spoken line without its pause marks."""
    return re.sub(r"\s+", " ", re.sub(r"<[^>]*>", " ", text)).strip()


# ---------------------------------------------------------------- asking Gemini
def _request(key: str, body: dict) -> bytes:
    request = urllib.request.Request(
        API, data=json.dumps(body).encode(), headers={"x-goog-api-key": key, "Content-Type": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=240) as answer:
        reply = json.load(answer)
    for step in reversed(reply.get("steps") or []):
        for part in reversed(step.get("content") or []):
            if step.get("type") == "model_output" and part.get("type") == "audio" and part.get("data"):
                return base64.b64decode(part["data"])
    raise VoiceError("Gemini answered without any sound; try again")


def _why(exc: urllib.error.HTTPError) -> tuple[str, str]:
    """What Google said: its short message, and the whole answer to look for limits in."""
    raw = exc.read().decode("utf-8", "replace")
    try:
        error = json.loads(raw)
        error = (error[0] if isinstance(error, list) else error)["error"]
        return str(error.get("message") or "")[:200], raw
    except (ValueError, KeyError, IndexError, TypeError):
        return "", raw


def ask(voice: dict, lines: list[tuple[str, str]]) -> tuple[bytes, int]:
    """The whole script in one request: the WAV, and which key (1 or 2) was used."""
    have = keys.read()
    if not have:
        raise VoiceError("no Gemini key on this computer yet. Run: run.sh --keys")
    content = []
    for text, tone in lines:
        part = {"type": "text", "text": text}
        if tone:
            part["annotations"] = [{"type": "speech_metadata", "style": tone}]
        content.append(part)
    body = {
        "model": voice["model"],
        "input": [{"type": "user_input", "content": content}],
        "response_format": {"type": "audio"},
        "generation_config": {"speech_config": [{"voice": voice["name"]}]},
    }
    for last_round in (False, True):
        said, wait, today = [], 10.0, 0
        for number, key in have:
            try:
                return _request(key, body), number
            except urllib.error.HTTPError as exc:
                message, raw = _why(exc)
                message = message.replace(key, "***")
                if exc.code == 429:
                    today += bool(re.search(r"per_?day", raw, re.I))
                    asked = re.search(r'"retryDelay":\s*"(\d+)', raw)
                    wait = max(wait, min(65.0, float(asked.group(1)) + 1 if asked else 30.0))
                    said.append(f"key {number}: limit used up")
                elif exc.code in (401, 403) or "api key" in message.lower():
                    said.append(f"key {number}: Google refused the key ({message or exc.code})")
                    today += 1
                elif exc.code >= 500:
                    said.append(f"key {number}: Google is busy ({exc.code})")
                else:  # the script itself was refused: the other key would hear the same
                    raise VoiceError(f"Gemini refused the script: {message or exc.code}") from None
            except (OSError, ValueError) as exc:
                said.append(f"key {number}: no answer ({type(exc).__name__})")
            print(f"voice: {said[-1]}")
        if last_round or today == len(have):  # waiting a minute would not help
            again = ". The free limit starts again at about 1:30 PM (12:30 PM in summer), India time"
            raise VoiceError("; ".join(said) + (again if any("limit" in x for x in said) else ""))
        time.sleep(wait)
    raise AssertionError("unreachable")


# ---------------------------------------------------------------- cutting the take into its lines
def _letters(text: str) -> list[str]:
    return [
        c for c in unicodedata.normalize("NFD", text)
        if unicodedata.category(c)[0] == "L" or 0x093E <= ord(c) <= 0x094C
    ]


def hear(a, sr: int) -> list[tuple[str, float, float]]:
    """Every word heard in the take, with when it starts and ends (speech to text, on this computer)."""
    import numpy as np
    from faster_whisper import WhisperModel

    m = int(len(a) * 16000 / sr)
    a16 = np.interp(np.linspace(0, len(a) - 1, m), np.arange(len(a)), a).astype("float32")
    model = WhisperModel("small", device="cpu", compute_type="int8", cpu_threads=min(6, os.cpu_count() or 4))
    found = model.transcribe(
        a16, language="hi", beam_size=5, temperature=0.0, word_timestamps=True, condition_on_previous_text=False
    )[0]
    return [(w.word, w.start, w.end) for s in found for w in s.words]


def _match(script: list[str], heard: list[tuple[str, float, float]]) -> tuple[dict[int, float], float]:
    """When each letter of the script was spoken, and how much of the script was heard (percent)."""
    import numpy as np

    got, when = [], []
    for word, start, end in heard:
        letters = _letters(word)
        for i, c in enumerate(letters):
            got.append(c)
            when.append(start + (end - start) * (i + 0.5) / len(letters))
    n, h = len(script), len(got)
    cost = np.zeros((n + 1, h + 1))
    cost[:, 0] = np.arange(n + 1)
    cost[0] = np.arange(h + 1)
    for i in range(1, n + 1):
        for j in range(1, h + 1):
            cost[i, j] = min(cost[i - 1, j - 1] + (script[i - 1] != got[j - 1]), cost[i - 1, j] + 1, cost[i, j - 1] + 1)
    at, i, j = {}, n, h
    while i and j:
        if cost[i, j] == cost[i - 1, j - 1] + (script[i - 1] != got[j - 1]):
            at[i - 1] = when[j - 1]
            i, j = i - 1, j - 1
        elif cost[i, j] == cost[i - 1, j] + 1:
            i -= 1
        else:
            j -= 1
    return at, max(0.0, 100 * (1 - cost[n, h] / n))


def _silences(a, sr: int) -> list[tuple[float, float]]:
    import numpy as np

    w = int(0.01 * sr)
    level = np.array([np.sqrt((a[k : k + w] ** 2).mean()) for k in range(0, len(a) - w, w)])
    loud = level > max(0.006, 0.03 * np.percentile(level, 95))
    runs, k = [], 0
    while k < len(loud):
        q = k
        while q < len(loud) and not loud[q]:
            q += 1
        if q - k >= 8:
            runs.append((k * 0.01, q * 0.01))
        k = max(q, k + 1)
    return runs


def cut(a, sr: int, lines: list[str], heard=None) -> tuple[list[tuple[float, float]], list[float], float]:
    """Where each line starts and ends, the silence after each, and the percent heard as written.

    The best set of silences is chosen for the whole take at once: near where the heard words say
    two lines meet, each line about as long as its letters, longer silences first."""
    import numpy as np

    count, total = len(lines), len(a) / sr
    script, own = [], []
    for k, text in enumerate(lines):
        for c in _letters(text):
            script.append(c)
            own.append(k)
    at, percent = _match(script, hear(a, sr) if heard is None else heard)
    runs = _silences(a, sr)
    first = runs[0][1] if runs and runs[0][0] < 0.02 else 0.0
    last = runs[-1][0] if runs and runs[-1][1] > total - 0.03 else total
    if count == 1:
        return [(first, last)], [0.6], percent
    inner = [r for r in runs if r[0] > first and r[1] < last]
    if len(inner) < count - 1:
        raise VoiceError("the voice ran the lines together, so they cannot be told apart. Make a new take (--new-take)")
    size = [own.count(k) for k in range(count)]
    rate = (last - first - sum(r[1] - r[0] for r in inner)) / len(script)
    want = []
    for k in range(count - 1):
        ends = [at[i] for i in at if own[i] == k]
        starts = [at[i] for i in at if own[i] == k + 1]
        want.append((max(ends) + min(starts)) / 2 if ends and starts else None)

    def line(k, start, end):
        quiet = sum(r[1] - r[0] for r in inner if r[0] >= start and r[1] <= end)
        return 3 * abs(np.log(max(0.05, end - start - quiet) / (size[k] * rate)))

    def edge(k, r):
        away = 0 if want[k] is None else min(1.5, max(0, r[0] - want[k], want[k] - r[1]))
        return away - 0.8 * min(1, r[1] - r[0])

    best = [{j: (line(0, first, r[0]) + edge(0, r), None) for j, r in enumerate(inner)}]
    for k in range(1, count - 1):
        before = best[k - 1]
        best.append({
            j: min((before[i][0] + line(k, inner[i][1], r[0]) + edge(k, r), i) for i in before if i < j)
            for j, r in enumerate(inner) if any(i < j for i in before)
        })
    j = min(best[-1], key=lambda i: best[-1][i][0] + line(count - 1, inner[i][1], last))
    edges = []
    for k in range(count - 2, -1, -1):
        edges.insert(0, inner[j])
        j = best[k][j][1]
    spans = list(zip([first] + [r[1] for r in edges], [r[0] for r in edges] + [last]))
    return spans, [r[1] - r[0] for r in edges] + [0.6], percent


# ---------------------------------------------------------------- the whole script, spoken and cut
def speak(prefs: dict, beats: list[dict], out: str, new_take: bool = False) -> None:
    """Gives every line its sound file (``f``), its length (``d``) and the pause after it.

    A take is kept under the script it speaks: the same words and tones are never asked for
    twice. Any change to them, or ``new_take``, is one new request for the whole script."""
    import numpy as np
    import soundfile as sf

    voice, pace = prefs["voice"], prefs["pace"]
    lines = [(b["say"], b["tone"]) for b in beats]
    name = hashlib.md5(json.dumps([voice["model"], voice["name"], lines], ensure_ascii=False).encode()).hexdigest()[:12]
    folder = f"{out}/lines"
    os.makedirs(folder, exist_ok=True)
    take, marks = f"{folder}/{name}.wav", f"{folder}/{name}.json"
    if new_take or not os.path.exists(take):
        sound, number = ask(voice, lines)
        sf.read(io.BytesIO(sound))  # a broken answer never replaces a take
        with open(f"{take}.part", "wb") as f:
            f.write(sound)
        os.replace(f"{take}.part", take)
        if os.path.exists(marks):
            os.remove(marks)
        print(f'voice: the whole script spoken by {voice["name"]} in one take (key {number})')
    a, sr = sf.read(take)
    a = a if a.ndim == 1 else a.mean(axis=1)
    if not len(a) or np.abs(a).max() < 0.01:
        raise VoiceError("no sound came. Make a new take (--new-take)")
    if os.path.exists(marks):
        found = json.load(open(marks, encoding="utf-8"))
    else:
        spans, gaps, percent = cut(a, sr, [plain(b["say"]) for b in beats])
        found = {"spans": spans, "gaps": gaps, "percent": round(percent)}
        json.dump(found, open(marks, "w", encoding="utf-8"))
    if found["percent"] < HEARD_ENOUGH:
        print(f'CHECK THE VOICE: only {found["percent"]}% of the script was recognised. Listen to it before you show it.')
    a = a / np.abs(a).max()  # one loudness for the whole take: its highs and lows stay
    for k, (b, (start, end), gap) in enumerate(zip(beats, found["spans"], found["gaps"])):
        x = a[max(0, int((start - 0.03) * sr)) : int((end + 0.06) * sr)].copy()
        fade = min(len(x) // 4, int(0.008 * sr))
        x[:fade] *= np.linspace(0, 1, fade)
        x[-fade:] *= np.linspace(1, 0, fade)
        b["f"] = f"{folder}/{name}-{k:02d}.wav"
        sf.write(b["f"], x, sr)
        b["d"] = round(len(x) / sr, 3)
        # the voice's own pause; now and then it goes quiet for seconds, which only looks stuck
        b["pause"] = round(min(pace["longest_pause"], max(pace["shortest_pause"], gap - 0.09)), 2)
