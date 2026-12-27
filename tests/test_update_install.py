"""Updating from the app: release notes, checksums, the background download and the run of the installer."""

from __future__ import annotations

import hashlib
import io
import json
import shutil
import time

import pytest

from mapcan import updates
from mapcan.userconfig import config_dir

from .conftest import REFERENCE


@pytest.fixture
def mapfile(tmp_path):
    p = tmp_path / "mapcan.yaml"
    shutil.copyfile(REFERENCE, p)
    return p


@pytest.fixture(autouse=True)
def _enabled(monkeypatch):
    monkeypatch.delenv("MAPCAN_NO_UPDATE_CHECK", raising=False)
    monkeypatch.delenv("CANMAP_NO_UPDATE_CHECK", raising=False)


def test_fetch_reads_size_checksum_file_and_notes(monkeypatch):
    body = ("## 1.4.0\n\n- **Mux** signals: see [the docs](https://x/y)\n* `PDF` export\nplain line\n"
            + "".join(f"- note {i}\n" for i in range(10)))
    monkeypatch.setattr(updates.urllib.request, "urlopen", lambda req, timeout: io.BytesIO(json.dumps({
        "tag_name": "v1.4.0", "body": body,
        "assets": [{"name": "mapcan-1.4.0-setup.exe", "browser_download_url": "https://a/setup", "size": 123},
                   {"name": "SHA256SUMS.txt", "browser_download_url": "https://a/sums"}]}).encode()))
    r = updates._fetch(2.0)
    assert (r["size"], r["sums"]) == (123, "https://a/sums")
    assert r["notes"][:2] == ["Mux signals: see the docs", "PDF export"]
    assert len(r["notes"]) == updates.NOTES_LIMIT


def test_parse_sums():
    h = "a" * 64
    text = f"{h}  mapcan-1.0.0-setup.exe\n{h.upper()} *other file.zip\nnot a hash  x\n"
    assert updates.parse_sums(text) == {"mapcan-1.0.0-setup.exe": h, "other file.zip": h}


def test_install_kind(monkeypatch):
    monkeypatch.setattr(updates.sys, "frozen", True, raising=False)
    monkeypatch.setattr(updates.os, "name", "nt")
    assert updates.install_kind() == ("installer", None)
    monkeypatch.setattr(updates.os, "name", "posix")
    assert updates.install_kind() == ("manual", None)
    monkeypatch.delattr(updates.sys, "frozen")
    for exe, cmd in (("C:/Users/a/pipx/venvs/mapcan/Scripts/python.exe", "pipx upgrade mapcan"),
                     ("/home/a/.local/share/uv/tools/mapcan/bin/python", "uv tool upgrade mapcan"),
                     ("/usr/bin/python3", "pip install --upgrade mapcan")):
        monkeypatch.setattr(updates.sys, "executable", exe)
        assert updates.install_kind() == ("command", cmd)


# --------------------------------------------------------------------------- the download


class _Response(io.BytesIO):
    def __init__(self, data: bytes):
        super().__init__(data)
        self.headers = {"Content-Length": str(len(data))}

    def __enter__(self):
        return self

    def __exit__(self, *a):
        self.close()


def _release(monkeypatch, installer: bytes, sums: str | None = None, *, version="999.0.0") -> dict:
    """A release on a fake GitHub: returns what check() would give for it."""
    name = f"mapcan-{version}-setup.exe"
    if sums is None:
        sums = f"{hashlib.sha256(installer).hexdigest()}  {name}\n"
    files = {"https://github.com/x/setup": installer, "https://github.com/x/sums": sums.encode()}
    monkeypatch.setattr(updates, "_open", lambda url, timeout=20.0: _Response(files[url]))
    return {"latest": version, "installer": "https://github.com/x/setup", "sums": "https://github.com/x/sums",
            "size": len(installer)}


def _wait(u: updates.Updater, state: str) -> None:
    for _ in range(500):
        if u.status()["state"] == state:
            return
        time.sleep(0.01)
    raise AssertionError(f"{u.status()} is not {state}")


def test_download_ready(monkeypatch):
    info = _release(monkeypatch, b"MZ" * 1000)
    u = updates.Updater()
    u.start(info)
    _wait(u, "ready")
    st = u.status()
    assert st["progress"] == 1.0 and st["error"] is None and st["version"] == "999.0.0"
    assert u.path == config_dir() / "updates" / "mapcan-999.0.0-setup.exe"
    assert u.path.read_bytes() == b"MZ" * 1000
    assert not list((config_dir() / "updates").glob("*.part"))


def test_checksum_mismatch_is_never_ready(monkeypatch):
    info = _release(monkeypatch, b"MZ" * 1000, sums=f"{'0' * 64}  mapcan-999.0.0-setup.exe\n")
    u = updates.Updater()
    u.start(info)
    _wait(u, "error")
    assert u.status()["error"] == "checksum" and not u.apply()
    assert not list((config_dir() / "updates").glob("mapcan-*"))


def test_download_without_a_checksum_is_refused(monkeypatch):
    for sums in ("", "no hashes here\n"):
        u = updates.Updater()
        u.start(_release(monkeypatch, b"MZ", sums=sums))
        _wait(u, "error")
        assert u.status()["error"] == "no-checksum"
    u = updates.Updater()
    u.start({"latest": "999.0.0", "installer": "https://github.com/x/setup", "sums": None})
    _wait(u, "error")
    assert u.status()["error"] == "no-checksum"


def test_download_only_from_github():
    for url in ("http://github.com/x", "https://evil.example/x", None):
        with pytest.raises(updates.UpdateError):
            updates._open(url)
    u = updates.Updater()
    u.start({"latest": "999.0.0", "installer": "https://evil.example/s.exe", "sums": "https://evil.example/sums"})
    _wait(u, "error")
    assert u.status()["error"] == "network"


def test_network_failure(monkeypatch):
    def boom(url, timeout=20.0):
        raise OSError("down")

    monkeypatch.setattr(updates, "_open", boom)
    u = updates.Updater()
    u.start({"latest": "999.0.0", "installer": "https://github.com/x/s", "sums": "https://github.com/x/sums"})
    _wait(u, "error")
    assert u.status()["error"] == "network"


def test_old_installers_are_removed_and_a_verified_one_is_reused(monkeypatch):
    info = _release(monkeypatch, b"MZ" * 10)
    folder = config_dir() / "updates"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / "mapcan-1.0.0-setup.exe").write_bytes(b"old")
    u = updates.Updater()
    u.start(info)
    _wait(u, "ready")
    assert [f.name for f in folder.iterdir()] == ["mapcan-999.0.0-setup.exe"]

    digest = updates._sha256(u.path)

    def opener(url, timeout=20.0):
        assert url.endswith("sums"), "the installer is already there and is not downloaded again"
        return _Response(f"{digest}  {u.path.name}\n".encode())

    monkeypatch.setattr(updates, "_open", opener)
    u2 = updates.Updater()
    u2.start(info)
    _wait(u2, "ready")


def test_cancel_stops_the_download_and_leaves_nothing(monkeypatch):
    class Slow(_Response):
        def read(self, n=-1):
            time.sleep(0.02)
            return super().read(1024)

    info = _release(monkeypatch, b"MZ" * 100_000)
    fake = updates._open

    def opener(url, timeout=20.0):
        r = fake(url)
        return Slow(r.read()) if url.endswith("setup") else r

    monkeypatch.setattr(updates, "_open", opener)
    u = updates.Updater()
    u.start(info)
    time.sleep(0.15)
    u.cancel()
    st = u.status()
    assert st["state"] == "idle" and st["error"] is None
    assert not list((config_dir() / "updates").glob("mapcan-999*setup.exe"))


def test_apply_and_launch(monkeypatch):
    info = _release(monkeypatch, b"MZ" * 10)
    u = updates.Updater()
    assert not u.apply()                                  # nothing is downloaded
    u.start(info)
    _wait(u, "ready")
    assert u.apply()
    calls = []
    monkeypatch.setattr(updates.os, "name", "nt")
    monkeypatch.setattr(updates.subprocess, "Popen", lambda args, **kw: calls.append((args, kw)))
    assert u.launch_pending()
    assert calls[0][0] == [str(u.path), "/SILENT", "/CLOSEAPPLICATIONS", "/restart=1"]
    assert not u.launch_pending()                         # only once


def test_launch_without_apply_does_nothing(monkeypatch):
    monkeypatch.setattr(updates.subprocess, "Popen", lambda *a, **k: pytest.fail("started"))
    assert not updates.Updater().launch_pending()


def test_payload(monkeypatch):
    monkeypatch.setattr(updates, "UPDATER", updates.Updater())
    monkeypatch.setattr(updates, "install_kind", lambda: ("installer", None))
    r = {**updates.empty(), "latest": "2.0.0", "newer": True, "installer": "https://github.com/x/s", "size": 5,
         "notes": ["a"]}
    p = updates.payload(r, can_apply=True)
    assert (p["state"], p["kind"], p["can_apply"], p["notes"], p["progress"]) == ("idle", "installer", True, ["a"], 0.0)
    assert updates.payload(r)["can_apply"] is False
    updates.UPDATER.state, updates.UPDATER.version = "ready", "1.5.0"        # a download of another version is stale
    assert updates.payload(r)["state"] == "idle"
    updates.UPDATER.version = "2.0.0"
    assert updates.payload(r)["state"] == "ready"
    monkeypatch.setattr(updates, "install_kind", lambda: ("command", "pipx upgrade mapcan"))
    q = updates.payload(r, can_apply=True)
    assert (q["kind"], q["command"], q["can_apply"]) == ("command", "pipx upgrade mapcan", False)


# --------------------------------------------------------------------------- the API


def _client(mapfile, **kw):
    from fastapi.testclient import TestClient

    from mapcan.web.app import create_app
    from mapcan.web.session import EditorSession

    return TestClient(create_app(EditorSession(mapfile), **kw))


def _github(monkeypatch, installer=b"MZ" * 50, kind=("installer", None)):
    info = _release(monkeypatch, installer)
    monkeypatch.setattr(updates, "UPDATER", updates.Updater())
    monkeypatch.setattr(updates, "install_kind", lambda: kind)
    monkeypatch.setattr(updates, "_fetch", lambda t: {**info, "url": "u", "notes": ["one"]})
    return info


def test_download_is_refused_when_nothing_can_be_installed(monkeypatch, mapfile):
    _github(monkeypatch)
    with _client(mapfile) as c:                                        # checks are off in this mode
        assert c.post("/api/update/download").status_code == 409
        assert c.post("/api/update/apply").status_code == 409
    _github(monkeypatch, kind=("command", "pipx upgrade mapcan"))
    with _client(mapfile, check_updates=True) as c:
        assert c.post("/api/update/download").status_code == 409       # a pipx copy is updated in a terminal
        body = c.get("/api/update").json()
        assert (body["kind"], body["command"], body["can_apply"]) == ("command", "pipx upgrade mapcan", False)


def test_download_then_apply_closes_the_window(monkeypatch, mapfile):
    _github(monkeypatch)
    quit_calls = []
    with _client(mapfile, check_updates=True, mode="app", on_quit=lambda: quit_calls.append(1)) as c:
        assert c.get("/api/update").json()["state"] == "idle"
        assert c.post("/api/update/apply").status_code == 409          # nothing downloaded yet
        assert c.post("/api/update/download").json()["state"] in ("downloading", "ready")
        for _ in range(500):
            body = c.get("/api/update").json()
            if body["state"] == "ready":
                break
            time.sleep(0.01)
        assert (body["state"], body["notes"], body["can_apply"]) == ("ready", ["one"], True)
        assert c.post("/api/update/apply").json() == {"ok": True}
        for _ in range(200):
            if quit_calls:
                break
            time.sleep(0.01)
        assert quit_calls == [1] and updates.UPDATER.pending is not None


def test_apply_needs_the_app_window(monkeypatch, mapfile):
    _github(monkeypatch)
    with _client(mapfile, check_updates=True, mode="serve") as c:      # a browser tab cannot restart itself
        assert c.get("/api/update").json()["can_apply"] is False
        c.post("/api/update/download")
        for _ in range(500):
            if c.get("/api/update").json()["state"] == "ready":
                break
            time.sleep(0.01)
        assert c.post("/api/update/apply").status_code == 409


def test_cancel_endpoint(monkeypatch, mapfile):
    _github(monkeypatch)
    with _client(mapfile, check_updates=True) as c:
        c.post("/api/update/download")
        assert c.post("/api/update/cancel").json()["state"] in ("idle", "ready")


def test_the_first_check_after_start_skips_the_cache(monkeypatch, mapfile):
    calls = []

    def fetch(timeout):
        calls.append(timeout)
        return {"latest": "999.0.0", "url": "u", "installer": None}

    monkeypatch.setattr(updates, "_fetch", fetch)
    cache = config_dir() / "update.json"
    cache.parent.mkdir(parents=True, exist_ok=True)
    cache.write_text(json.dumps({"latest": "0.0.1", "checked": time.time()}), encoding="utf-8")   # fresh cache
    with _client(mapfile, check_updates=True) as c:
        # A new start asks GitHub even though the cache is fresh; a page reload uses the cache
        assert c.get("/api/update").json()["latest"] == "999.0.0" and len(calls) == 1
        assert c.get("/api/update").json()["latest"] == "999.0.0" and len(calls) == 1
    with _client(mapfile, check_updates=True) as c:
        c.get("/api/update")
        assert len(calls) == 2                                  # the next start asks again
