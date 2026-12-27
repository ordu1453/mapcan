"""Check for a new mapcan version on GitHub Releases and, for the Windows installer, update from the app.

The editor asks GitHub on every start; the result is also cached for a day in ``~/.mapcan/update.json``
(for page reloads and the command line), so that GitHub is not contacted more often than needed.
The check is turned off by the environment variable ``MAPCAN_NO_UPDATE_CHECK=1``.

The installer is downloaded in the background to ``~/.mapcan/updates/`` and checked against the
``SHA256SUMS.txt`` of the same release; a file whose checksum is missing or does not match is never run.
The app runs it only when the user asks, after the window is closed (:meth:`Updater.launch_pending`).
"""

from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

from . import __version__
from .userconfig import config_dir

REPO = "ordu1453/mapcan"
API_URL = f"https://api.github.com/repos/{REPO}/releases/latest"
RELEASES_URL = f"https://github.com/{REPO}/releases/latest"
CACHE_TTL = 24 * 3600
SUMS_NAME = "SHA256SUMS.txt"
INSTALLER_NAME = re.compile(r"mapcan-\d+\.\d+\.\d+-setup\.exe")
NOTES_LIMIT = 5
CHUNK = 256 * 1024


def parse_version(v: str) -> tuple[int, ...] | None:
    """"v1.2.3" / "1.2" → (1, 2, 3) / (1, 2, 0); pre-releases and garbage → None."""
    m = re.fullmatch(r"v?(\d+)\.(\d+)(?:\.(\d+))?", v.strip())
    return (int(m[1]), int(m[2]), int(m[3] or 0)) if m else None


def is_newer(latest: str, current: str = __version__) -> bool:
    a, b = parse_version(latest), parse_version(current)
    return a is not None and b is not None and a > b


def disabled() -> bool:
    flag = os.environ.get("MAPCAN_NO_UPDATE_CHECK") or os.environ.get("CANMAP_NO_UPDATE_CHECK") or ""
    return flag.strip() not in ("", "0")


def _notes(body: str) -> list[str]:
    """The bullet points of the release notes as plain text (the body is Markdown written on GitHub)."""
    out = []
    for line in body.splitlines():
        m = re.match(r"\s*[-*]\s+(.*\S)", line)
        if not m:
            continue
        text = re.sub(r"\[([^\]]*)\]\([^)]*\)", r"\1", m[1])
        text = re.sub(r"[*_`]", "", text).strip()
        if text:
            out.append(text[:200])
        if len(out) == NOTES_LIMIT:
            break
    return out


def _fetch(timeout: float) -> dict:
    req = urllib.request.Request(API_URL, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": f"mapcan/{__version__}",
    })
    with urllib.request.urlopen(req, timeout=timeout) as r:  # noqa: S310 — a fixed https address
        data = json.load(r)
    assets = data.get("assets", [])
    installer = next((a for a in assets if a.get("name", "").endswith("-setup.exe")), None)
    sums = next((a for a in assets if a.get("name") == SUMS_NAME), None)
    return {"latest": str(data.get("tag_name", "")).lstrip("v"),
            "url": data.get("html_url") or RELEASES_URL,
            "installer": installer["browser_download_url"] if installer else None,
            "size": installer.get("size") if installer else None,
            "sums": sums["browser_download_url"] if sums else None,
            "notes": _notes(str(data.get("body") or ""))}


def empty() -> dict:
    """The answer when there is nothing to say (checks are off or GitHub is unreachable)."""
    return {"current": __version__, "latest": None, "newer": False, "url": RELEASES_URL, "installer": None,
            "size": None, "sums": None, "notes": []}


def check(timeout: float = 4.0, use_cache: bool = True) -> dict:
    """Information about the latest version: {current, latest, newer, url, installer, size, sums, notes}.

    Network errors are not raised: if GitHub is unreachable, ``newer`` = False.
    """
    result = empty()
    if disabled():
        return result
    cache = config_dir() / "update.json"
    info = None
    if use_cache:
        try:
            cached = json.loads(cache.read_text(encoding="utf-8"))
            if time.time() - float(cached.get("checked", 0)) < CACHE_TTL:
                info = cached
        except (OSError, ValueError, TypeError):
            pass
    if info is None:
        try:
            info = {**_fetch(timeout), "checked": time.time()}
        except Exception:  # noqa: BLE001 — no network, API rate limit, unexpected response
            return result
        try:
            cache.parent.mkdir(parents=True, exist_ok=True)
            cache.write_text(json.dumps(info), encoding="utf-8")
        except OSError:
            pass
    latest = info.get("latest") or None
    result.update(latest=latest, newer=bool(latest) and is_newer(latest),
                  url=info.get("url") or RELEASES_URL, installer=info.get("installer"),
                  size=info.get("size"), sums=info.get("sums"), notes=info.get("notes") or [])
    return result


# --------------------------------------------------------------------------- how mapcan was installed


def install_kind() -> tuple[str, str | None]:
    """How this copy was installed: ("installer", None) can update itself, ("command", cmd) is updated in a
    terminal, ("manual", None) is a portable build that is replaced by hand."""
    if getattr(sys, "frozen", False):
        return ("installer", None) if os.name == "nt" else ("manual", None)
    exe = sys.executable.replace("\\", "/").lower()
    if "/pipx/" in exe:
        return "command", "pipx upgrade mapcan"
    if "/uv/tools/" in exe:
        return "command", "uv tool upgrade mapcan"
    return "command", "pip install --upgrade mapcan"


# --------------------------------------------------------------------------- download and install


class UpdateError(Exception):
    """A failed download; ``code`` is what the editor shows: network, checksum, no-checksum, disk."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


def _open(url: str | None, timeout: float = 20.0):
    if not url or not url.startswith("https://github.com/"):
        raise UpdateError("network")
    req = urllib.request.Request(url, headers={"User-Agent": f"mapcan/{__version__}"})
    return urllib.request.urlopen(req, timeout=timeout)  # noqa: S310 — https://github.com/ only, checked above


def parse_sums(text: str) -> dict[str, str]:
    """``sha256sum`` output: "<hash>  <name>" (a "*" before the name marks binary mode)."""
    out = {}
    for line in text.splitlines():
        m = re.fullmatch(r"([0-9a-fA-F]{64})\s+\*?(\S.*?)\s*", line)
        if m:
            out[m[2]] = m[1].lower()
    return out


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        while chunk := f.read(CHUNK):
            h.update(chunk)
    return h.hexdigest()


class Updater:
    """One background download at a time. States: idle, downloading, ready, error."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._cancel = threading.Event()
        self._thread: threading.Thread | None = None
        self.pending: Path | None = None
        self._reset()

    def _reset(self) -> None:
        self.state, self.done, self.total = "idle", 0, 0
        self.error: str | None = None
        self.version: str | None = None
        self.path: Path | None = None

    def status(self) -> dict:
        with self._lock:
            progress = min(1.0, self.done / self.total) if self.total else 0.0
            return {"state": self.state, "progress": progress, "error": self.error, "version": self.version}

    def start(self, info: dict) -> None:
        """Start downloading the installer of ``info`` (a result of :func:`check`); no-op while one is running."""
        with self._lock:
            if self.state == "downloading":
                return
            self._reset()
            self.state, self.version = "downloading", info.get("latest")
            self.total = int(info.get("size") or 0)
            self._cancel.clear()
            self._thread = threading.Thread(target=self._run, args=(dict(info),), daemon=True, name="mapcan-update")
            self._thread.start()

    def cancel(self) -> None:
        self._cancel.set()
        thread = self._thread
        if thread is not None and thread.is_alive():
            thread.join(timeout=5)
        with self._lock:
            if self.state == "downloading":
                self._reset()

    def _fail(self, code: str) -> None:
        with self._lock:
            if self._cancel.is_set():
                self._reset()
            else:
                self.state, self.error = "error", code

    def _finish(self, path: Path) -> None:
        with self._lock:
            self.state, self.path, self.done = "ready", path, self.total or self.done

    def _run(self, info: dict) -> None:
        try:
            name = f"mapcan-{info['latest']}-setup.exe"
            if not INSTALLER_NAME.fullmatch(name):
                raise UpdateError("network")
            if not info.get("sums"):
                raise UpdateError("no-checksum")
            with _open(info["sums"]) as r:
                expected = parse_sums(r.read(1_000_000).decode("utf-8", "replace")).get(name)
            if not expected:
                raise UpdateError("no-checksum")
            folder = config_dir() / "updates"
            folder.mkdir(parents=True, exist_ok=True)
            for old in folder.glob("mapcan-*"):
                if old.name != name:
                    old.unlink(missing_ok=True)
            final, part = folder / name, folder / (name + ".part")
            if final.is_file() and _sha256(final) == expected:
                self._finish(final)
                return
            digest = hashlib.sha256()
            with _open(info.get("installer")) as r, open(part, "wb") as f:
                total = int(r.headers.get("Content-Length") or info.get("size") or 0)
                with self._lock:
                    self.total = total
                while chunk := r.read(CHUNK):
                    if self._cancel.is_set():
                        raise UpdateError("cancelled")
                    f.write(chunk)
                    digest.update(chunk)
                    with self._lock:
                        self.done += len(chunk)
            if digest.hexdigest() != expected:
                part.unlink(missing_ok=True)
                raise UpdateError("checksum")
            os.replace(part, final)
            self._finish(final)
        except UpdateError as e:
            self._fail(e.code)
        except OSError as e:
            self._fail("disk" if isinstance(e, PermissionError) or getattr(e, "errno", None) in (13, 28) else "network")
        except Exception:  # noqa: BLE001 — whatever fails in the background must not take the editor down
            self._fail("network")

    def apply(self) -> bool:
        """Mark the downloaded installer to be run when the app exits (:meth:`launch_pending`)."""
        with self._lock:
            if self.state != "ready" or self.path is None or not self.path.is_file():
                return False
            self.pending = self.path
            return True

    def launch_pending(self) -> bool:
        """Run the installer chosen by :meth:`apply`; called after the window and the server are closed.

        It closes any mapcan process left over and starts the new version when it is done (``/restart=1`` is
        read by packaging/mapcan.iss).
        """
        path, self.pending = self.pending, None
        if path is None or os.name != "nt":
            return False
        flags = getattr(subprocess, "DETACHED_PROCESS", 0) | getattr(subprocess, "CREATE_NEW_PROCESS_GROUP", 0)
        try:
            subprocess.Popen([str(path), "/SILENT", "/CLOSEAPPLICATIONS", "/restart=1"],  # noqa: S603
                             close_fds=True, creationflags=flags)
        except OSError:
            return False
        return True


UPDATER = Updater()


def payload(result: dict, *, can_apply: bool = False) -> dict:
    """What /api/update answers: the check, how this copy is updated and the state of the download."""
    kind, command = install_kind()
    st = UPDATER.status()
    if st["version"] and st["version"] != result.get("latest"):      # a download of an older version is stale
        st = {"state": "idle", "progress": 0.0, "error": None, "version": None}
    return {"current": result["current"], "latest": result["latest"], "newer": result["newer"], "url": result["url"],
            "installer": result["installer"], "size": result["size"], "notes": result["notes"],
            "kind": kind, "command": command, "can_apply": can_apply and kind == "installer",
            "state": st["state"], "progress": st["progress"], "error": st["error"]}
