#!/usr/bin/env python3
"""Vastranand Academy from the command line (the Task tracker's personal token; never printed).

  academy.py places                      every module and function a video can be filed under
  academy.py list [words]                what the library has
  academy.py add <listing.json>          send a demo video and list it (or its remade video)
  academy.py change <ref> <change.json>  its module and function, title, description, words
  academy.py captions <ref> <file.srt>   its spoken lines, so the search finds them
  academy.py live <ref>                  staff see it now (its feature is out)
  academy.py off <ref>                   take it out of the library (its files are kept)

listing.json, with files named beside it:
  {"ref": "2026-12-26-payroll-demo", "platform": "panel", "screens": ["admin-hr-payroll"],
   "title": "...", "description": "...", "keywords": ["salary", "वेतन"],
   "moments": [{"at": 0, "cap": "..."}], "video": "demo.mp4", "small": "demo-phone.mp4",
   "poster": "demo.jpg", "captions": "demo.srt", "captions_in_picture": true,
   "live": true}                         (or "pr_urls": [...] when its feature is not out yet)
  Add "module", "function" and "reason" only to choose the place yourself.
"""

from __future__ import annotations

import json
import os
import struct
import sys
import urllib.error
import urllib.request
from pathlib import Path

API = os.environ.get("VASTRA_TT_API", "https://api.vastranand.com/v1/tech-tasks") + "/academy"
TYPES = {".mp4": "video/mp4", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png"}
FILES = ("video", "small", "poster")


def stop(text: str) -> None:
    sys.exit(text)


def token() -> str:
    kept = Path.home() / ".config/vastranand/tt_token"
    value = os.environ.get("VASTRA_TT_TOKEN") or (kept.read_text() if kept.is_file() else "")
    if not value.strip():
        stop("No Task tracker token (see the Tech tasks section of ~/.claude/CLAUDE.md: Token first).")
    return value.strip()


def call(method: str, path: str = "", body: dict | None = None) -> dict:
    request = urllib.request.Request(
        API + path,
        method=method,
        data=None if body is None else json.dumps(body).encode(),
        headers={
            "Authorization": f"Bearer {token()}",
            "Content-Type": "application/json",
            "User-Agent": "vastranand-academy",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as answer:
            return json.load(answer).get("data")
    except urllib.error.HTTPError as error:
        text = error.read().decode(errors="replace")
        try:
            said = json.loads(text)
            detail = said.get("detail")
            text = said.get("message") or (detail.get("message") if isinstance(detail, dict) else detail)
        except ValueError:
            pass
        stop(f"Core refused ({error.code}): {text}")
    except urllib.error.URLError as error:
        stop(f"Core did not answer: {error.reason}")


def seconds_of(video: Path) -> int:
    """The length an .mp4 says in its own header (moov/mvhd)."""
    with video.open("rb") as f:
        end = video.stat().st_size

        def boxes(until: int):
            while f.tell() + 8 <= until:
                start = f.tell()
                size, name = struct.unpack(">I4s", f.read(8))
                if size == 1:
                    size = struct.unpack(">Q", f.read(8))[0]
                stop_at = start + size if size else until
                yield name, stop_at
                f.seek(stop_at)

        for name, moov_end in boxes(end):
            if name != b"moov":
                continue
            for inner, _ in boxes(moov_end):
                if inner == b"mvhd":
                    version = f.read(4)[0]
                    f.read(16 if version else 8)
                    scale, length = struct.unpack(">IQ" if version else ">II", f.read(12 if version else 8))
                    return max(1, round(length / scale))
    stop(f"{video.name}: this .mp4 does not say how long it is.")
    return 0


def put(link: dict, file: Path) -> None:
    size = file.stat().st_size
    print(f"sending {link['part']}: {file.name} ({size / 1048576:.1f} MB)", flush=True)
    with file.open("rb") as body:
        request = urllib.request.Request(
            link["url"],
            method="PUT",
            data=body,
            headers={"Content-Type": link["content_type"], "Content-Length": str(size)},
        )
        try:
            urllib.request.urlopen(request, timeout=900).close()
        except urllib.error.HTTPError as error:
            stop(f"The storage refused {file.name} ({error.code}).")
        except urllib.error.URLError as error:
            stop(f"{file.name} was not sent: {error.reason}")


def add(listing: Path) -> dict:
    data = json.loads(listing.read_text(encoding="utf-8"))
    files = {part: (listing.parent / data.pop(part)).resolve() for part in FILES if data.get(part)}
    if "video" not in files:
        stop('Name the video: "video": "demo.mp4".')
    if data.get("captions"):
        data["captions"] = (listing.parent / data["captions"]).read_text(encoding="utf-8-sig")
    for file in files.values():
        if not file.is_file() or file.suffix.lower() not in TYPES:
            stop(f"{file} is not an .mp4, .jpg or .png file that exists.")
    data["duration_seconds"] = seconds_of(files["video"])
    links = call(
        "POST",
        "/uploads",
        {
            "ref": data["ref"],
            "files": [
                {"part": p, "content_type": TYPES[f.suffix.lower()], "size_bytes": f.stat().st_size}
                for p, f in files.items()
            ],
        },
    )["items"]
    for link in links:
        put(link, files[link["part"]])
        data[f"{link['part']}_key"] = link["key"]
    return call("POST", "", data)


def main(args: list[str]) -> None:
    command, rest = (args[0], args[1:]) if args else ("", [])
    if command == "places" and not rest:
        for row in call("GET", "/places")["items"]:
            print(f"{row['module']}: {', '.join(row['functions'])}")
        return
    if command == "list":
        asked = " ".join(rest).lower()
        for v in call("GET")["items"]:
            line = f"{v['ref']} · {v['status']} · {v['module']} › {v['function']} · {v['title']}"
            if asked in line.lower():
                print(line)
        return
    if command == "add" and len(rest) == 1:
        saved = add(Path(rest[0]))
    elif command == "change" and len(rest) == 2:
        saved = call("PATCH", f"/{rest[0]}", json.loads(Path(rest[1]).read_text(encoding="utf-8")))
    elif command == "captions" and len(rest) == 2:
        text = Path(rest[1]).read_text(encoding="utf-8-sig")
        saved = call("PATCH", f"/{rest[0]}", {"captions": text})
    elif command in ("live", "off") and len(rest) == 1:
        saved = call("POST", f"/{rest[0]}/{command}")
    else:
        stop(__doc__)
    print(f"{saved['ref']} · {saved['status']} · {saved['module']} › {saved['function']} · {saved['title']}")
    if saved.get("reason"):
        print(saved["reason"])


if __name__ == "__main__":
    main(sys.argv[1:])
