"""The Gemini keys of this computer, and the small screen to put them in.

    python keys.py          opens the screen in the browser
    python keys.py --check  says which keys are saved and whether Google takes them

Two keys at most: the second is asked when the first one's limit is used up. They are kept in
~/.config/vastranand/ (only this user can read them). They are never shown again, never put in
a story, a repository or a log, and never sent anywhere but to Google.
"""

from __future__ import annotations

import html
import os
import re
import secrets
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

FOLDER = os.path.expanduser("~/.config/vastranand")
FILES = {1: "gemini_key", 2: "gemini_key_2"}
SHAPE = re.compile(r"^[A-Za-z0-9._-]{30,200}$")
MODELS = "https://generativelanguage.googleapis.com/v1beta/models?pageSize=1"  # a look: speaks nothing, uses no voice limit
OPEN_FOR = 2 * 60 * 60


def _path(number: int) -> str:
    return os.path.join(FOLDER, FILES[number])


def read() -> list[tuple[int, str]]:
    """The saved keys in the order they are asked, each once."""
    found: list[tuple[int, str]] = []
    for number in FILES:
        try:
            key = open(_path(number), encoding="utf-8").read().strip()
        except (OSError, UnicodeDecodeError):
            continue
        if SHAPE.match(key) and key not in [k for _, k in found]:
            found.append((number, key))
    return found


def save(number: int, key: str) -> None:
    os.makedirs(FOLDER, exist_ok=True)
    part = _path(number) + ".part"
    if os.path.exists(part):
        os.remove(part)
    with os.fdopen(os.open(part, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), "w") as f:
        f.write(key)
    os.replace(part, _path(number))


def accepted(key: str) -> bool | None:
    """Whether Google takes the key; None when Google could not be asked."""
    try:
        with urllib.request.urlopen(urllib.request.Request(MODELS, headers={"x-goog-api-key": key}), timeout=20):
            return True
    except urllib.error.HTTPError as exc:
        return False if exc.code in (400, 401, 403) else None
    except OSError:
        return None


# ---------------------------------------------------------------- the screen
PAGE = """<!DOCTYPE html><html lang="hi"><head><meta charset="utf-8"><title>Gemini keys</title>
<meta name="viewport" content="width=device-width,initial-scale=1"><style>
*{box-sizing:border-box}body{margin:0;background:#140d0a;color:#FCE7C8;font:17px/1.55 "Noto Sans Devanagari",system-ui,sans-serif}
main{max-width:620px;margin:auto;padding:32px 18px 48px}h1{font-size:30px;line-height:1.25;margin:0 0 6px}p{margin:0;color:#d9b792}
form{margin-top:22px;padding:18px;background:#2a130a;border:1px solid #5a2f1d;border-radius:14px}
label{display:block;font-weight:700;font-size:19px}.s{margin:2px 0 12px}.ok{color:#9fe0a8}.no{color:#ffb4a2}
input{width:100%;height:48px;padding:0 14px;font-size:16px;color:#fff;background:#140d0a;border:1px solid #7a4a30;border-radius:10px}
button{min-height:46px;margin:12px 8px 0 0;padding:0 20px;font:700 16px/1 inherit;font-family:inherit;border-radius:10px;border:1px solid #F2B544;background:#F2B544;color:#241005;cursor:pointer}
button.x{background:none;color:#FCE7C8;border-color:#7a4a30}:focus-visible{outline:3px solid #fff;outline-offset:2px}
.m{margin-top:18px;padding:12px 16px;border-radius:10px;background:#4a2214;color:#fff}a{color:#F2B544}</style></head><body><main>
<h1>Gemini की keys</h1><p>पहली key की सीमा ख़त्म होने पर दूसरी key अपने आप लगेगी। Keys सिर्फ़ इसी कंप्यूटर पर रहती हैं।</p>
__MESSAGE__ __FORMS__
<p style="margin-top:22px">Key यहाँ बनती है: <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">aistudio.google.com/apikey</a>. काम हो जाने पर यह पेज बंद कर दीजिए।</p>
</main></body></html>"""
FORM = """<form method="post" autocomplete="off"><input type="hidden" name="number" value="{n}">
<label for="k{n}">{name}</label><p class="s {css}">{state}</p>
<input id="k{n}" name="key" type="password" autocomplete="off" spellcheck="false" placeholder="Key यहाँ paste कीजिए (Ctrl + V)">
<button name="do" value="save">सेव करें</button>{remove}</form>"""


def _page(message: str = "") -> bytes:
    have = [n for n, _ in read()]
    forms = "".join(
        FORM.format(
            n=n, name=name, css="ok" if n in have else "no", state="सेव है" if n in have else "अभी नहीं डाली",
            remove='<button class="x" name="do" value="remove">हटाएँ</button>' if n in have else "",
        )
        for n, name in ((1, "पहली key"), (2, "दूसरी key"))
    )
    note = f'<div class="m" role="status">{html.escape(message)}</div>' if message else ""
    return PAGE.replace("__MESSAGE__", note).replace("__FORMS__", forms).encode()


def _do(form: dict[str, list[str]]) -> str:
    number = {"1": 1, "2": 2}.get(form.get("number", [""])[0])
    if number is None:
        return "यह key पहचानी नहीं गई।"
    name = "पहली key" if number == 1 else "दूसरी key"
    if form.get("do", [""])[0] == "remove":
        if os.path.exists(_path(number)):
            os.remove(_path(number))
        return f"{name} हटा दी।"
    key = re.sub(r"\s+", "", form.get("key", [""])[0])
    if not SHAPE.match(key):
        return f"{name} सेव नहीं हुई: पूरी key नहीं आई ({len(key)} अक्षर)। दोबारा Copy करके paste कीजिए।"
    if any(k == key and n != number for n, k in read()):
        return f"{name} सेव नहीं हुई: यही key पहले से दूसरी जगह सेव है।"
    good = accepted(key)
    if good is False:
        return f"{name} सेव नहीं हुई: Google ने इस key को नहीं माना।"
    save(number, key)
    return f"{name} सेव हो गई और Google ने मान ली।" if good else f"{name} सेव हो गई, पर अभी Google से जाँच नहीं हो पाई।"


def screen() -> None:
    door = secrets.token_urlsafe(18)  # only the page opened from here can reach the form

    class Handler(BaseHTTPRequestHandler):
        def log_message(self, *a):
            pass

        def _answer(self, code: int, body: bytes = b"") -> None:
            self.send_response(code)
            self.send_header("Content-Type", "text/html; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("X-Frame-Options", "DENY")
            self.end_headers()
            self.wfile.write(body)

        def _ours(self) -> bool:
            return self.path == f"/{door}" and self.headers.get("Host") == f"127.0.0.1:{self.server.server_address[1]}"

        def do_GET(self):
            self._answer(200, _page()) if self._ours() else self._answer(404)

        def do_POST(self):
            size = int(self.headers.get("Content-Length") or 0)
            if not self._ours() or size > 4000:
                return self._answer(404)
            self._answer(200, _page(_do(urllib.parse.parse_qs(self.rfile.read(size).decode("utf-8", "replace")))))

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    url = f"http://127.0.0.1:{server.server_address[1]}/{door}"
    print(f"The key screen: {url}\n(open for two hours; Ctrl + C closes it)", flush=True)
    closing = threading.Timer(OPEN_FOR, server.shutdown)
    closing.daemon = True
    closing.start()
    if "--no-open" not in sys.argv:
        webbrowser.open(url)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass


def check() -> None:
    have = dict(read())
    for number in FILES:
        if number not in have:
            print(f"key {number}: not saved")
        else:
            print(f"key {number}: saved, " + {True: "Google takes it", False: "Google refuses it", None: "Google could not be asked"}[accepted(have[number])])


if __name__ == "__main__":
    check() if "--check" in sys.argv else screen()
