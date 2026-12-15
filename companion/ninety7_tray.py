"""
Ninety7 Connect — Windows PC System Tray Companion
Pairs permanently with a staff profile via a 8-character pairing code,
provides 1-click clipboard sending (text or screenshots) to My Devices or Office Rooms,
global keyboard hotkey (Ctrl + Alt + 9) to send clipboard instantly from anywhere,
1-click copy of the latest received text, and desktop toast alerts.
"""

from __future__ import annotations

import ctypes
from ctypes import wintypes
import io
import json
import os
import subprocess
import sys
import threading
import tkinter as tk
from pathlib import Path
from tkinter import messagebox, simpledialog
import webbrowser

import pystray
import requests
from PIL import Image, ImageDraw, ImageGrab

CONFIG_DIR = Path.home() / ".ninety7-connect"
CONFIG_FILE = CONFIG_DIR / "tray.json"

HOTKEY_ID = 9709
MOD_ALT = 0x0001
MOD_CONTROL = 0x0002
VK_9 = 0x39
WM_HOTKEY = 0x0312


def read_clipboard_text() -> str:
    root = tk.Tk()
    root.withdraw()
    try:
        text = root.clipboard_get()
    except tk.TclError:
        text = ""
    finally:
        root.destroy()
    return text.strip()


def read_clipboard_image_bytes() -> tuple[bytes, str] | None:
    try:
        clip = ImageGrab.grabclipboard()
        if isinstance(clip, Image.Image):
            buf = io.BytesIO()
            clip.save(buf, format="PNG")
            return buf.getvalue(), "screenshot-clipboard.png"
        if isinstance(clip, list) and len(clip) > 0:
            first_path = Path(str(clip[0]))
            if first_path.is_file() and first_path.stat().st_size <= 25 * 1024 * 1024:
                return first_path.read_bytes(), first_path.name
    except Exception:
        pass
    return None


def write_clipboard_text(text: str) -> None:
    if sys.platform.startswith("win"):
        subprocess.run(["clip"], input=text.encode("utf-16-le"), check=False)
        return
    root = tk.Tk()
    root.withdraw()
    try:
        root.clipboard_clear()
        root.clipboard_append(text)
        root.update()
    finally:
        root.destroy()


def build_tray_icon() -> Image.Image:
    base_dir = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parent))
    ico_path = base_dir / "ninety7_icon.ico"
    if ico_path.exists():
        try:
            return Image.open(ico_path).convert("RGBA").resize((64, 64))
        except Exception:
            pass
    img = Image.new("RGBA", (64, 64), (0, 168, 132, 255))
    draw = ImageDraw.Draw(img)
    draw.rounded_rectangle((4, 4, 60, 60), radius=14, fill=(0, 128, 105, 255))
    draw.ellipse((44, 10, 54, 20), fill=(250, 204, 21, 255))
    draw.rounded_rectangle((16, 48, 48, 54), radius=3, fill=(250, 204, 21, 255))
    return img


def load_config() -> dict | None:
    if not CONFIG_FILE.exists():
        return None
    try:
        return json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
    except Exception:
        return None


def save_config(cfg: dict) -> None:
    CONFIG_DIR.mkdir(parents=True, exist_ok=True)
    CONFIG_FILE.write_text(json.dumps(cfg, indent=2), encoding="utf-8")


def pair_interactively() -> dict | None:
    root = tk.Tk()
    root.withdraw()
    try:
        server_url = simpledialog.askstring(
            "Ninety7 Connect Setup",
            "Enter your Ninety7 Connect Server URL:",
            initialvalue="https://ninety7-connect-wbhm.vercel.app",
            parent=root,
        )
        if not server_url:
            return None
        server_url = server_url.strip().rstrip("/")

        code = simpledialog.askstring(
            "Pair Windows Tray",
            "Enter the 8-character Pairing Code (from 'Pair Device' in the web app):",
            parent=root,
        )
        if not code:
            return None

        label = simpledialog.askstring(
            "Device Name",
            "Name for this PC Tray:",
            initialvalue=f"{os.environ.get('COMPUTERNAME', 'Office')} Tray",
            parent=root,
        )
        if not label:
            label = "Office PC Tray"

        resp = requests.post(
            f"{server_url}/api/invites/{code.strip()}/redeem",
            json={"deviceLabel": label.strip(), "platform": "Windows Tray"},
            headers={"User-Agent": "ninety7-tray/1.1 Windows"},
            timeout=15,
        )
        if not resp.ok:
            err = resp.json().get("error", resp.text)
            messagebox.showerror("Pairing Failed", str(err), parent=root)
            return None

        data = resp.json()
        cfg = {
            "serverUrl": server_url,
            "token": data["rawToken"],
            "userId": data["user"]["id"],
            "userName": data["user"]["name"],
            "deviceId": data["device"]["id"],
            "deviceLabel": data["device"]["label"],
        }
        save_config(cfg)
        messagebox.showinfo(
            "Paired Permanently",
            f"Connected as {cfg['userName']} ({cfg['deviceLabel']}).\n"
            "Shortcut: Press Ctrl + Alt + 9 anytime to send clipboard!",
            parent=root,
        )
        return cfg
    finally:
        root.destroy()


class Ninety7TrayApp:
    def __init__(self, cfg: dict) -> None:
        self.cfg = cfg
        self.rooms: list[dict] = []
        self.latest_items: list[dict] = []
        self.seen_ids: set[str] = set()
        self.auto_sync = bool(cfg.get("autoClipSync", False))
        self.last_clip_text = ""
        self.stop_event = threading.Event()
        self.icon = pystray.Icon(
            "ninety7-connect",
            build_tray_icon(),
            f"Ninety7 Connect — {cfg['userName']} (Ctrl+Alt+9)",
            menu=self._build_menu(),
        )

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.cfg['token']}",
            "User-Agent": "ninety7-tray/1.1 Windows",
        }

    def _build_menu(self) -> pystray.Menu:
        room_items = [
            pystray.MenuItem(
                f"# {r['name']}",
                lambda _, room_id=r["id"], room_name=r["name"]: self.send_clipboard(
                    "room", room_id, f"# {room_name}"
                ),
            )
            for r in self.rooms
        ]
        return pystray.Menu(
            pystray.MenuItem(
                f"{self.cfg['userName']} ({self.cfg['deviceLabel']})",
                None,
                enabled=False,
            ),
            pystray.MenuItem("Hotkey: Ctrl + Alt + 9 -> Send Clipboard", None, enabled=False),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem(
                "Send Clipboard -> My Devices",
                lambda: self.send_clipboard("personal", self.cfg["userId"], "My Devices"),
            ),
            pystray.MenuItem(
                "Send Clipboard -> Office Room",
                pystray.Menu(*room_items) if room_items else None,
                enabled=bool(room_items),
            ),
            pystray.MenuItem("Copy Latest Received Text", self.copy_latest_text),
            pystray.MenuItem(
                "Auto-Sync PC Clipboard (My Devices)",
                self.toggle_auto_sync,
                checked=lambda _: self.auto_sync,
            ),
            pystray.Menu.SEPARATOR,
            pystray.MenuItem("Open Desktop App Window", self.open_web, default=True),
            pystray.MenuItem("Unpair & Reset Config", self.reset_pairing),
            pystray.MenuItem("Quit", self.quit_app),
        )

    def open_web(self) -> None:
        url = self.cfg["serverUrl"]
        if sys.platform.startswith("win"):
            candidates = [
                Path(os.environ.get("ProgramFiles(x86)", "")) / "Microsoft/Edge/Application/msedge.exe",
                Path(os.environ.get("ProgramFiles", "")) / "Microsoft/Edge/Application/msedge.exe",
                Path(os.environ.get("ProgramFiles", "")) / "Google/Chrome/Application/chrome.exe",
                Path(os.environ.get("LOCALAPPDATA", "")) / "Google/Chrome/Application/chrome.exe",
            ]
            for exe in candidates:
                if exe.exists():
                    subprocess.Popen([str(exe), f"--app={url}"])
                    return
        webbrowser.open(url)

    def _upload_binary(self, scope_type: str, scope_id: str, data: bytes, filename: str, mime: str) -> None:
        prep = requests.post(
            f"{self.cfg['serverUrl']}/api/files/prepare",
            headers=self._headers(),
            json={
                "scopeType": scope_type,
                "scopeId": scope_id,
                "fileName": filename,
                "fileSize": len(data),
                "mimeType": mime,
            },
            timeout=15,
        )
        if prep.status_code == 401:
            self._handle_revoked()
            return
        prep.raise_for_status()
        target = prep.json()
        storage_key = target["storageKey"]

        if target["mode"] == "direct_local":
            up = requests.post(
                f"{self.cfg['serverUrl']}/api/files/upload",
                headers=self._headers(),
                files={"file": (filename, data, mime)},
                data={"storageKey": storage_key},
                timeout=30,
            )
            up.raise_for_status()
        else:
            up = requests.put(
                target["uploadUrl"],
                data=data,
                headers={"Content-Type": mime},
                timeout=30,
            )
            up.raise_for_status()

        create = requests.post(
            f"{self.cfg['serverUrl']}/api/items",
            headers=self._headers(),
            json={
                "scopeType": scope_type,
                "scopeId": scope_id,
                "fileName": filename,
                "fileSize": len(data),
                "mimeType": mime,
                "storageKey": storage_key,
            },
            timeout=15,
        )
        create.raise_for_status()

    def send_clipboard(self, scope_type: str, scope_id: str, label: str) -> None:
        img_payload = read_clipboard_image_bytes()
        if img_payload:
            raw_bytes, fname = img_payload
            mime = "image/png" if fname.lower().endswith(".png") else "application/octet-stream"
            try:
                self._upload_binary(scope_type, scope_id, raw_bytes, fname, mime)
                self.icon.notify(f"Sent {fname} to {label}.", "Ninety7 Connect")
            except Exception as exc:
                self.icon.notify(f"Upload failed: {exc}", "Ninety7 Connect")
            return

        text = read_clipboard_text()
        if not text:
            self.icon.notify("Clipboard has no text or screenshot.", "Ninety7 Connect")
            return
        try:
            resp = requests.post(
                f"{self.cfg['serverUrl']}/api/items",
                headers=self._headers(),
                json={
                    "scopeType": scope_type,
                    "scopeId": scope_id,
                    "textContent": text,
                },
                timeout=10,
            )
            if resp.status_code == 401:
                self._handle_revoked()
                return
            if resp.ok:
                self.icon.notify(f"Sent clipboard text to {label}.", "Ninety7 Connect")
        except Exception as exc:
            self.icon.notify(f"Send failed: {exc}", "Ninety7 Connect")

    def copy_latest_text(self) -> None:
        for item in self.latest_items:
            if item.get("textContent"):
                write_clipboard_text(item["textContent"])
                self.icon.notify(
                    f"Copied text from {item.get('senderName', 'Staff')}.",
                    "Ninety7 Connect",
                )
                return
        self.icon.notify("No recent text snippets found.", "Ninety7 Connect")

    def reset_pairing(self) -> None:
        if CONFIG_FILE.exists():
            CONFIG_FILE.unlink()
        self.quit_app()

    def quit_app(self) -> None:
        self.stop_event.set()
        self.icon.stop()

    def _handle_revoked(self) -> None:
        self.icon.notify(
            "This device was removed by your school admin.",
            "Ninety7 Connect — Access Revoked",
        )
        if CONFIG_FILE.exists():
            CONFIG_FILE.unlink()
        self.quit_app()

    def _hotkey_loop(self) -> None:
        if not sys.platform.startswith("win"):
            return
        try:
            user32 = ctypes.windll.user32
            if not user32.RegisterHotKey(None, HOTKEY_ID, MOD_CONTROL | MOD_ALT, VK_9):
                return
            msg = wintypes.MSG()
            while not self.stop_event.is_set():
                if user32.PeekMessageW(ctypes.byref(msg), None, 0, 0, 1):
                    if msg.message == WM_HOTKEY and msg.wParam == HOTKEY_ID:
                        self.send_clipboard("personal", self.cfg["userId"], "My Devices")
                else:
                    self.stop_event.wait(0.12)
            user32.UnregisterHotKey(None, HOTKEY_ID)
        except Exception:
            pass

    def toggle_auto_sync(self) -> None:
        self.auto_sync = not self.auto_sync
        self.cfg["autoClipSync"] = self.auto_sync
        save_config(self.cfg)
        if self.auto_sync:
            self.last_clip_text = read_clipboard_text()
            self.icon.notify("Copied PC text now syncs automatically.", "Auto-Clipboard ON")
        else:
            self.icon.notify("Auto-Clipboard paused.", "Auto-Clipboard OFF")

    def _clipboard_watch_loop(self) -> None:
        while not self.stop_event.is_set():
            try:
                if self.auto_sync:
                    cur = read_clipboard_text()
                    if cur and cur != self.last_clip_text:
                        self.last_clip_text = cur
                        self.send_clipboard("personal", self.cfg["userId"], "My Devices")
            except Exception:
                pass
            self.stop_event.wait(2.2)

    def _poll_loop(self) -> None:
        first_sync = True
        while not self.stop_event.is_set():
            try:
                resp = requests.get(
                    f"{self.cfg['serverUrl']}/api/companion/latest",
                    headers=self._headers(),
                    timeout=10,
                )
                if resp.status_code == 401:
                    self._handle_revoked()
                    return
                if resp.ok:
                    data = resp.json()
                    rooms = data.get("rooms", [])
                    items = data.get("latestItems", [])

                    if rooms != self.rooms:
                        self.rooms = rooms
                        self.icon.menu = self._build_menu()
                        self.icon.update_menu()

                    self.latest_items = items
                    if first_sync:
                        self.seen_ids = {i["id"] for i in items}
                        first_sync = False
                    else:
                        for item in reversed(items):
                            if item["id"] not in self.seen_ids:
                                self.seen_ids.add(item["id"])
                                if item.get("senderDeviceId") != self.cfg["deviceId"]:
                                    txt = item.get("textContent") or ""
                                    if (
                                        self.auto_sync
                                        and item.get("scopeType") == "personal"
                                        and txt
                                        and not item.get("fileName")
                                    ):
                                        self.last_clip_text = txt
                                        write_clipboard_text(txt)
                                    preview = item.get("fileName") or txt[:90]
                                    self.icon.notify(
                                        preview or "New shared item",
                                        f"{item.get('senderName', 'Staff')} · Ninety7 Connect",
                                    )
            except Exception:
                pass
            self.stop_event.wait(5)

    def run(self) -> None:
        worker = threading.Thread(target=self._poll_loop, daemon=True)
        worker.start()
        hotkey = threading.Thread(target=self._hotkey_loop, daemon=True)
        hotkey.start()
        clip_watcher = threading.Thread(target=self._clipboard_watch_loop, daemon=True)
        clip_watcher.start()
        self.icon.run()


def main() -> None:
    cfg = load_config()
    if not cfg:
        cfg = pair_interactively()
        if not cfg:
            return
    app = Ninety7TrayApp(cfg)
    app.run()


if __name__ == "__main__":
    main()
