"""Raise a plugin's version when it changed on main but its version did not.

Claude Code updates a plugin only when its version is higher, so a change pushed without a
new version never reaches anyone. Run by .github/workflows/raise-plugin-versions.yml on each
push to main: python3 raise_versions.py <before sha> <after sha>. It edits each such
plugin's .claude-plugin/plugin.json (patch + 1) and prints one line per plugin it raised.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

NO_COMMIT = "0" * 40


def git(*args: str) -> str:
    return subprocess.run(["git", *args], check=True, capture_output=True, text=True).stdout


def version_at(sha: str, manifest: str) -> str | None:
    try:
        return json.loads(git("show", f"{sha}:{manifest}")).get("version")
    except (subprocess.CalledProcessError, json.JSONDecodeError):
        return None


def raised(version: str) -> str:
    m = re.fullmatch(r"(\d+)\.(\d+)\.(\d+)", version)
    if not m:
        raise SystemExit(f"not a MAJOR.MINOR.PATCH version: {version!r}")
    major, minor, patch = (int(x) for x in m.groups())
    return f"{major}.{minor}.{patch + 1}"


def main(before: str, after: str) -> None:
    if before == NO_COMMIT:
        return  # a new branch: nothing to compare with
    changed = git("diff", "--name-only", before, after, "--", "plugins/").split()
    plugins = sorted({"/".join(p.split("/")[:2]) for p in changed if p.count("/") >= 2})
    for plugin in plugins:
        manifest = f"{plugin}/.claude-plugin/plugin.json"
        old, new = version_at(before, manifest), version_at(after, manifest)
        if old is None or new is None or old != new:
            continue  # a new or removed plugin, or its version was raised already
        path = Path(manifest)
        text = path.read_text()
        bumped = raised(new)
        path.write_text(re.sub(r'("version"\s*:\s*")[^"]*"', rf'\g<1>{bumped}"', text, count=1))
        if json.loads(path.read_text()).get("version") != bumped:
            raise SystemExit(f"could not write the new version in {manifest}")
        print(f"{plugin.split('/')[1]} {new} -> {bumped}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
