"""The app window without the system's title bar (Windows): the top bar of the editor is the title bar.

The window keeps its frame, so Windows still does what a window does: the shadow and the round corners, resizing,
snapping to the edges (also Win+arrows) and the animations. Only the strip of the caption is given to the page:

- the page marks its top bar as the place to drag the window with (CSS ``app-region``; WebView2 does the rest: the
  drag, the double click, the menu of the window on the right button);
- the buttons of the page and its top edge send their commands here (``command``).

Other systems, and a WebView2 too old for ``app-region``, keep the system's title bar.
"""

from __future__ import annotations

import ctypes
import os
import sys
import threading
from ctypes import wintypes

WM_WINDOWPOSCHANGING, WM_WINDOWPOSCHANGED = 0x0046, 0x0047
WM_NCCALCSIZE = 0x0083
WM_SYSCOMMAND = 0x0112
WM_NCLBUTTONDOWN = 0x00A1
WM_RESIZE_TOP = 0x8000 + 0x6D      # WM_APP + …: "start resizing by the top edge", handled in the thread of the window
HTTOP = 12
GWLP_WNDPROC = -4
SM_CYSIZEFRAME, SM_CXPADDEDBORDER = 33, 92
SWP_NOSIZE, SWP_NOMOVE, SWP_NOZORDER, SWP_NOACTIVATE, SWP_FRAMECHANGED = 0x01, 0x02, 0x04, 0x10, 0x20
HWND_TOPMOST, HWND_NOTOPMOST = -1, -2
VK_LBUTTON = 0x01
SYSTEM_COMMANDS = {"minimize": 0xF020, "maximize": 0xF030, "restore": 0xF120, "close": 0xF060}


class _NcCalcSize(ctypes.Structure):
    _fields_ = [("rects", wintypes.RECT * 3), ("pos", ctypes.c_void_p)]


class _WindowPos(ctypes.Structure):
    _fields_ = [("hwnd", wintypes.HWND), ("after", wintypes.HWND), ("x", ctypes.c_int), ("y", ctypes.c_int),
                ("cx", ctypes.c_int), ("cy", ctypes.c_int), ("flags", wintypes.UINT)]


def _user32():
    """user32 with the types of 64-bit handles; a copy of its own: pywebview uses ``ctypes.windll`` in its own way."""
    u = ctypes.WinDLL("user32")
    hwnd, ptr = wintypes.HWND, ctypes.c_ssize_t
    message = [hwnd, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
    for name, args, result in (
        ("SetWindowLongPtrW" if ctypes.sizeof(ptr) == 8 else "SetWindowLongW", [hwnd, ctypes.c_int, ptr], ptr),
        ("CallWindowProcW", [ptr, *message], ptr),
        ("SendMessageW", message, ptr),
        ("PostMessageW", message, wintypes.BOOL),
        ("SetWindowPos", [hwnd, hwnd, *[ctypes.c_int] * 4, wintypes.UINT], wintypes.BOOL),
        ("IsZoomed", [hwnd], wintypes.BOOL),
        ("IsIconic", [hwnd], wintypes.BOOL),
        ("GetDpiForWindow", [hwnd], wintypes.UINT),
        ("GetSystemMetricsForDpi", [ctypes.c_int, wintypes.UINT], ctypes.c_int),
        ("GetAsyncKeyState", [ctypes.c_int], ctypes.c_short),
        ("ReleaseCapture", [], wintypes.BOOL),
    ):
        f = getattr(u, name)
        f.argtypes, f.restype = args, result
    return u


class TitleBar:
    """The caption of one window. ``active``: the page draws it, with the buttons of the window."""

    def __init__(self) -> None:
        self.active = False
        self._hwnd = 0
        self._old = 0
        self._normal = True     # neither maximized nor minimized
        self._restoring = False
        self._proc = None       # the callback has to live as long as the window

    def install(self, window) -> None:
        """Take the caption away before the window (of pywebview) is shown; without WebView2 it stays."""
        form = getattr(window, "native", None)
        view = getattr(form, "webview", None)
        if os.name != "nt" or not hasattr(view, "CoreWebView2InitializationCompleted"):
            return

        def ready(sender, args) -> None:
            try:
                sender.CoreWebView2.Settings.IsNonClientRegionSupportEnabled = True
            except Exception as e:  # noqa: BLE001 — an old WebView2: the window could not be moved without its caption
                print(f"mapcan: the system title bar stays: {e}", file=sys.stderr)
                self._restore()

        view.CoreWebView2InitializationCompleted += ready
        self._u = _user32()
        self._hwnd = form.Handle.ToInt64()
        proc = ctypes.WINFUNCTYPE(ctypes.c_ssize_t, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)
        self._proc = proc(self._on_message)
        self._old = self._set_proc(ctypes.cast(self._proc, ctypes.c_void_p).value)
        self.active = True
        # Not before the window is shown: WinForms would take it for shown already, and not maximize it
        window.events.shown += self._frame_changed

    def _set_proc(self, proc: int) -> int:
        f = getattr(self._u, "SetWindowLongPtrW" if ctypes.sizeof(ctypes.c_void_p) == 8 else "SetWindowLongW")
        return f(self._hwnd, GWLP_WNDPROC, proc)

    def _frame_changed(self) -> None:
        self._u.SetWindowPos(self._hwnd, None, 0, 0, 0, 0,
                             SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED)

    def _restore(self) -> None:
        self.active = False
        self._frame_changed()

    def _on_message(self, hwnd, message, wparam, lparam) -> int:
        if self.active and message == WM_NCCALCSIZE and wparam:
            # The frame as the system makes it, but the client area starts at the top edge. A maximized window reaches
            # over the edges of the screen by its frame: there the page starts below it
            size = _NcCalcSize.from_address(lparam)
            top = size.rects[0].top
            result = self._u.CallWindowProcW(self._old, hwnd, message, wparam, lparam)
            size.rects[0].top = top + (self._frame_height(hwnd) if self._u.IsZoomed(hwnd) else 0)
            return result
        if message == WM_WINDOWPOSCHANGED:
            # WinForms sets the size of a restored window once more, with the height of a caption added to it: Windows
            # has restored the right one already
            normal = not (self._u.IsZoomed(hwnd) or self._u.IsIconic(hwnd))
            self._restoring, self._normal = self.active and normal and not self._normal, normal
            try:
                return self._u.CallWindowProcW(self._old, hwnd, message, wparam, lparam)
            finally:
                self._restoring = False
        if message == WM_WINDOWPOSCHANGING and self._restoring:
            _WindowPos.from_address(lparam).flags |= SWP_NOSIZE | SWP_NOMOVE
        if message == WM_RESIZE_TOP:
            # With the button released meanwhile the window would stick to the pointer
            if self._u.GetAsyncKeyState(VK_LBUTTON) < 0:
                self._u.ReleaseCapture()
                self._u.SendMessageW(hwnd, WM_NCLBUTTONDOWN, HTTOP, lparam)
            return 0
        return self._u.CallWindowProcW(self._old, hwnd, message, wparam, lparam)

    def _frame_height(self, hwnd) -> int:
        dpi = self._u.GetDpiForWindow(hwnd)
        return sum(self._u.GetSystemMetricsForDpi(m, dpi) for m in (SM_CYSIZEFRAME, SM_CXPADDEDBORDER))

    @property
    def maximized(self) -> bool:
        return self.active and bool(self._u.IsZoomed(self._hwnd))

    def command(self, name: str) -> None:
        """A button of the window, or "resize-top". Posted, not called: the caller is not the thread of the window."""
        if not self.active:
            return
        if name == "resize-top":
            point = wintypes.POINT()
            self._u.GetCursorPos(ctypes.byref(point))
            self._u.PostMessageW(self._hwnd, WM_RESIZE_TOP, 0, (point.y & 0xFFFF) << 16 | point.x & 0xFFFF)
        elif name in SYSTEM_COMMANDS:
            post = threading.Timer(0.1 if name == "close" else 0, self._u.PostMessageW,
                                   (self._hwnd, WM_SYSCOMMAND, SYSTEM_COMMANDS[name], 0))
            post.start()        # closing waits for the answer to the page, which has nowhere to go afterwards

    def bring_to_front(self) -> None:
        """Above the other windows, then back to normal. ctypes lets the other threads run while the window answers;
        a property of the window set through pythonnet does not, and its messages are handled in Python here."""
        for after in (HWND_TOPMOST, HWND_NOTOPMOST):
            self._u.SetWindowPos(self._hwnd, after, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)
