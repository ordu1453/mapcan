"""The app window without the system's title bar: what the messages of the window get, with user32 replaced."""

from __future__ import annotations

import ctypes
import sys
from types import SimpleNamespace

import pytest

from mapcan import launcher, titlebar
from mapcan.titlebar import TitleBar

HWND = 77


class User32:
    """The window procedure of the system (``default``) and the state of the window, as far as the title bar asks."""

    def __init__(self):
        self.posted, self.sent, self.positions = [], [], []
        self.zoomed = self.iconic = False
        self.button = -1
        self.default = lambda message, lparam: 0

    def CallWindowProcW(self, _old, _hwnd, message, _wparam, lparam):  # noqa: N802 — the names of user32
        return self.default(message, lparam)

    def IsZoomed(self, _hwnd):  # noqa: N802
        return self.zoomed

    def IsIconic(self, _hwnd):  # noqa: N802
        return self.iconic

    def GetDpiForWindow(self, _hwnd):  # noqa: N802
        return 96

    def GetSystemMetricsForDpi(self, _metric, _dpi):  # noqa: N802
        return 4

    def GetAsyncKeyState(self, _key):  # noqa: N802
        return self.button

    def GetCursorPos(self, point):  # noqa: N802
        point._obj.x, point._obj.y = -5, 9

    def ReleaseCapture(self):  # noqa: N802
        self.sent.append("release")

    def PostMessageW(self, *args):  # noqa: N802
        self.posted.append(args)

    def SendMessageW(self, *args):  # noqa: N802
        self.sent.append(args)

    def SetWindowPos(self, *args):  # noqa: N802
        self.positions.append(args)


@pytest.fixture
def bar(monkeypatch):
    class Timer:
        def __init__(self, _delay, function, args):
            self.start = lambda: function(*args)

    monkeypatch.setattr(titlebar, "threading", SimpleNamespace(Timer=Timer))
    b = TitleBar()
    b._u, b._hwnd, b.active = User32(), HWND, True
    return b


def _client_top(bar) -> int:
    size = titlebar._NcCalcSize()
    size.rects[0].top = 100

    def default(message, lparam):
        titlebar._NcCalcSize.from_address(lparam).rects[0].top += 31      # the frame and the caption
        return 0

    bar._u.default = default
    bar._on_message(HWND, titlebar.WM_NCCALCSIZE, 1, ctypes.addressof(size))
    return size.rects[0].top


def test_the_page_starts_at_the_top_edge(bar):
    assert _client_top(bar) == 100
    bar._u.zoomed = True
    assert _client_top(bar) == 108          # a maximized window is over the edge of the screen by its frame
    bar.active = False
    assert _client_top(bar) == 131          # the title bar of the system


def test_restoring_keeps_the_size(bar):
    """WinForms adds the height of a caption while the window is being restored; other changes of the size pass."""
    flags = []

    def default(message, _lparam):
        if message == titlebar.WM_WINDOWPOSCHANGED:
            bar._u.default = lambda *_a: 0
            pos = titlebar._WindowPos()
            bar._on_message(HWND, titlebar.WM_WINDOWPOSCHANGING, 0, ctypes.addressof(pos))
            flags.append(pos.flags)
        return 0

    for zoomed, iconic in ((0, 0), (1, 0), (0, 0), (0, 1), (0, 0), (0, 0)):
        bar._u.zoomed, bar._u.iconic, bar._u.default = zoomed, iconic, default
        bar._on_message(HWND, titlebar.WM_WINDOWPOSCHANGED, 0, 0)
    assert flags == [0, 0, 3, 0, 3, 0]


def test_the_buttons_and_the_top_edge(bar):
    api = launcher.DialogApi(lambda: None, bar)
    assert api.window_state() == {"custom": True, "maximized": False}
    for name in ("minimize", "maximize", "restore", "close", "format-disk"):
        api.window_command(name)
    assert [(m, w) for _h, m, w, _l in bar._u.posted] == [(titlebar.WM_SYSCOMMAND, c) for c in
                                                         (0xF020, 0xF030, 0xF120, 0xF060)]
    bar._u.posted.clear()
    api.window_command("resize-top")
    ((_hwnd, message, wparam, lparam),) = bar._u.posted
    assert lparam == 9 << 16 | 0xFFFB
    bar._on_message(HWND, message, wparam, lparam)
    assert bar._u.sent == ["release", (HWND, titlebar.WM_NCLBUTTONDOWN, titlebar.HTTOP, lparam)]
    bar._u.button = 0                       # released already
    bar._on_message(HWND, message, wparam, lparam)
    assert len(bar._u.sent) == 2


def test_the_system_title_bar_stays_elsewhere():
    b = TitleBar()
    b.install(SimpleNamespace(native=None))
    assert launcher.DialogApi(lambda: None, b).window_state() == {"custom": False, "maximized": False}
    b.command("close")                      # nothing to send it to
    assert not b.active


@pytest.mark.skipif(sys.platform != "win32", reason="user32")
def test_install(monkeypatch, capsys):
    """On a window of the system: the procedure is replaced; an old WebView2 brings the title bar back."""
    monkeypatch.setattr(titlebar.TitleBar, "_set_proc", lambda self, proc: 5)

    class Events(list):
        def __iadd__(self, handler):
            self.append(handler)
            return self

    view = SimpleNamespace(CoreWebView2InitializationCompleted=Events())
    window = SimpleNamespace(events=SimpleNamespace(shown=Events()),
                             native=SimpleNamespace(webview=view, Handle=SimpleNamespace(ToInt64=lambda: 0)))
    b = TitleBar()
    b.install(window)
    assert b.active and b._old == 5 and window.events.shown == [b._frame_changed]
    b._u = User32()
    b.bring_to_front()
    assert [p[1] for p in b._u.positions] == [titlebar.HWND_TOPMOST, titlebar.HWND_NOTOPMOST]

    (ready,) = view.CoreWebView2InitializationCompleted
    settings = SimpleNamespace()
    ready(SimpleNamespace(CoreWebView2=SimpleNamespace(Settings=settings)), None)
    assert settings.IsNonClientRegionSupportEnabled is True and b.active
    ready(SimpleNamespace(CoreWebView2=None), None)
    assert not b.active and "title bar stays" in capsys.readouterr().err
