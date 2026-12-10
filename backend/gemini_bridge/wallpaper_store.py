"""只读本机壁纸白名单管理与安全文件选择（供 prism-web 插件使用）。

安全边界：
- 仅允许用户通过本机原生文件对话框显式选择单个本地图片/视频文件。
- 严格校验扩展名与 MIME 白名单，拒绝 HTML、SVG、脚本、UNC 路径、符号链接与超大文件。
- 不支持任意路径传参，不支持外链 URL；所有访问均通过 256 位随机 token 校验。
"""

from __future__ import annotations

import base64
import hmac
import json
import os
import secrets
import subprocess
import sys
import time
from pathlib import Path

from .settings import read_json, write_json

ALLOWLIST_FILE = "wallpaper_allowlist.json"
MAX_FILE_BYTES = 200 * 1024 * 1024  # 200 MiB 上限
INLINE_DATA_URL_MAX_BYTES = 512 * 1024  # 小图 <= 512 KiB 可附带 dataUrl 兜底

IMAGE_MIME = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".avif": "image/avif",
}

VIDEO_MIME = {
    ".mp4": "video/mp4",
    ".webm": "video/webm",
}

ALLOWED_MIME = {**IMAGE_MIME, **VIDEO_MIME}


class WallpaperError(Exception):
    def __init__(self, code: str, message: str):
        super().__init__(message)
        self.code = code


def _allowlist_path(directory: Path) -> Path:
    return Path(directory) / ALLOWLIST_FILE


def _validate_local_file(raw_path: str) -> tuple[Path, str, str, int]:
    """校验本机壁纸文件路径、类型与大小，返回 (resolved_path, mime, kind, size)。"""
    text = str(raw_path or "").strip()
    if not text:
        raise WallpaperError("cancelled", "未选择壁纸文件。")
    if text.startswith("\\\\") or text.startswith("//") or text.startswith("\\\\?\\"):
        raise WallpaperError("invalid_path", "不允许使用网络 UNC 或设备路径作为壁纸。")
    p = Path(text)
    if not p.is_absolute():
        raise WallpaperError("invalid_path", "壁纸路径必须是绝对路径。")
    if p.is_symlink():
        raise WallpaperError("invalid_path", "不允许使用符号链接作为壁纸。")
    try:
        resolved = p.resolve(strict=True)
    except OSError as exc:
        raise WallpaperError("not_found", f"壁纸文件不存在或无法访问：{exc}") from exc
    if not resolved.is_file():
        raise WallpaperError("invalid_path", "所选壁纸不是普通文件。")
    ext = resolved.suffix.lower()
    mime = ALLOWED_MIME.get(ext)
    if not mime:
        raise WallpaperError("unsupported_type", f"不支持的壁纸文件格式：{ext or '(无扩展名)'}")
    kind = "video" if ext in VIDEO_MIME else "image"
    try:
        size = resolved.stat().st_size
    except OSError as exc:
        raise WallpaperError("unavailable", f"无法读取壁纸文件信息：{exc}") from exc
    if size <= 0 or size > MAX_FILE_BYTES:
        raise WallpaperError("too_large", "壁纸文件为空或超过 200 MB 上限。")
    return resolved, mime, kind, size


def _open_native_file_dialog() -> str:
    """调用操作系统原生文件选择器选择单张图片或视频。"""
    if sys.platform == "win32":
        # 优先使用 PowerShell WinForms OpenFileDialog，避免某些精简 Python 缺少 tkinter
        ps_script = (
            "Add-Type -AssemblyName System.Windows.Forms; "
            "$dlg = New-Object System.Windows.Forms.OpenFileDialog; "
            "$dlg.Title = '选择壁纸图片或视频 (Prism Web)'; "
            "$dlg.Filter = '壁纸媒体 (*.png;*.jpg;*.jpeg;*.webp;*.gif;*.avif;*.mp4;*.webm)|"
            "*.png;*.jpg;*.jpeg;*.webp;*.gif;*.avif;*.mp4;*.webm'; "
            "$dlg.Multiselect = $false; "
            "if ($dlg.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { "
            "[Console]::OutputEncoding = [System.Text.Encoding]::UTF8; "
            "Write-Output $dlg.FileName }"
        )
        try:
            proc = subprocess.run(
                ["powershell", "-NoProfile", "-STA", "-Command", ps_script],
                capture_output=True,
                text=True,
                encoding="utf-8",
                timeout=120,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            if proc.returncode == 0:
                return (proc.stdout or "").strip()
        except (OSError, subprocess.SubprocessError):
            pass

    if sys.platform == "darwin":
        script = (
            'POSIX path of (choose file with prompt "Select Wallpaper (Image/Video)" '
            'of type {"public.image", "public.mpeg-4", "org.webmproject.webm"})'
        )
        try:
            proc = subprocess.run(["osascript", "-e", script], capture_output=True, text=True, timeout=120)
            if proc.returncode == 0:
                return (proc.stdout or "").strip()
            return ""
        except (OSError, subprocess.SubprocessError):
            pass

    # 通用回退：tkinter.filedialog
    try:
        import tkinter as tk
        from tkinter import filedialog

        root = tk.Tk()
        root.withdraw()
        try:
            root.attributes("-topmost", True)
        except Exception:
            pass
        selected = filedialog.askopenfilename(
            title="Select Wallpaper",
            filetypes=[
                ("Wallpaper Media", "*.png *.jpg *.jpeg *.webp *.gif *.avif *.mp4 *.webm"),
            ],
        )
        root.destroy()
        return str(selected or "").strip()
    except Exception as exc:
        raise WallpaperError("unavailable", f"当前环境无法打开原生文件选择器：{exc}") from exc


def pick_wallpaper(directory: Path, *, port: int | None = None, file_path: str | None = None) -> dict:
    """弹出原生文件对话框（或测试时传入路径）并登记只读白名单条目。"""
    chosen = file_path if file_path is not None else _open_native_file_dialog()
    if not chosen:
        return {"cancelled": True}

    resolved, mime, kind, size = _validate_local_file(chosen)
    token = secrets.token_urlsafe(32)
    entry = {
        "token": token,
        "path": str(resolved),
        "name": resolved.name,
        "mime": mime,
        "kind": kind,
        "size": size,
        "selectedAt": time.time(),
    }
    write_json(_allowlist_path(directory), {"active": entry})

    result = {
        "cancelled": False,
        "token": token,
        "name": resolved.name,
        "mime": mime,
        "kind": kind,
        "size": size,
        "streamUrl": f"http://127.0.0.1:{port}/wallpaper/{token}" if port else None,
    }
    # 小尺寸静态图额外附带 dataUrl，离线或未启动 loopback 服务时也能直接渲染
    if kind == "image" and size <= INLINE_DATA_URL_MAX_BYTES:
        try:
            raw = resolved.read_bytes()
            b64 = base64.b64encode(raw).decode("ascii")
            result["dataUrl"] = f"data:{mime};base64,{b64}"
        except OSError:
            pass
    return result


def clear_wallpaper(directory: Path) -> dict:
    """清除已登记的壁纸白名单。"""
    p = _allowlist_path(directory)
    try:
        if p.exists():
            p.unlink()
    except OSError:
        write_json(p, {"active": None})
    return {"cleared": True}


def resolve_wallpaper_token(directory: Path, token: str) -> dict | None:
    """根据 token 常量时间校验并返回只读壁纸条目；无效或文件失效时返回 None。"""
    if not isinstance(token, str) or not token or len(token) > 128:
        return None
    data = read_json(_allowlist_path(directory), {})
    active = data.get("active") if isinstance(data, dict) else None
    if not isinstance(active, dict):
        return None
    expected = active.get("token")
    if not isinstance(expected, str) or not hmac.compare_digest(expected, token):
        return None
    try:
        resolved, mime, kind, size = _validate_local_file(active.get("path", ""))
    except WallpaperError:
        return None
    return {
        "path": resolved,
        "name": resolved.name,
        "mime": mime,
        "kind": kind,
        "size": size,
    }
