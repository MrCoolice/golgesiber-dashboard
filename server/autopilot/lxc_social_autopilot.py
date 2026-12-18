#!/usr/bin/env python3
"""
GölgeSiber & Gece Lore & Dalaman Airport Suites — 7/24 Proxmox LXC Social Autopilot v2
Zero-Windows-dependency engine using Nextcloud WebDAV + OCS API,
Meta Instagram Graph API v27.0, YouTube Data API v3, and Telegram @d8el_bot Inline Keyboard.

Features:
- 7/24 Instagram Reels + 1:1 Cover + Story auto-publishing (5-min systemd timer)
- 5-Channel Live Analytics (3 IG accounts + 2 YouTube channels via OAuth2 refresh)
- 48-Hour A/B Format Winner Detector & Shorts-to-Long Documentary Radar (AGENTS.md Rule 9)
- Proactive Token & Overdue Publish Health Watchdog (deduplicated Telegram alerts)
- Telegram @d8el_bot One-Click Inline Keyboard Approval (Approve / Pause / Publish Now)
- Weekly Monday 09:30 5-Channel Executive Briefing & Competitor Outlier Radar sync
"""

import argparse
import base64
import datetime as dt
import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
SERVER_DIR = BASE_DIR.parent
SECRETS_DIR = Path(os.environ.get("SOCIAL_SECRETS_DIR", str(SERVER_DIR / "secrets")))
DATA_DIR = Path(os.environ.get("SOCIAL_DATA_DIR", str(SERVER_DIR / "data")))
LOG_DIR = BASE_DIR / "logs"

DATA_DIR.mkdir(parents=True, exist_ok=True)
LOG_DIR.mkdir(parents=True, exist_ok=True)

GRAPH_API = "https://graph.facebook.com/v27.0"
YT_API = "https://www.googleapis.com/youtube/v3"
QUEUE_REMOTE = "_YAYIN_KUYRUGU"
ARCHIVE_REMOTE = "_YAYIN_KUYRUGU/_YAYINLANDI"

ANALYTICS_FILE = DATA_DIR / "social-analytics.json"
HEALTH_FILE = DATA_DIR / "social-health.json"
HEALTH_ALERTS_FILE = DATA_DIR / "health-alerts.json"
TG_STATE_FILE = DATA_DIR / "tg-state.json"
WEEKLY_FILE = DATA_DIR / "weekly-briefing.json"
OUTLIER_FILE = DATA_DIR / "outlier-radar.json"
REMINDERS_FILE = DATA_DIR / "social-reminders.json"
STORY_STATE_FILE = DATA_DIR / "story-cooldown.json"

STORY_ENABLED_CHANNELS = {"dalamanairportsuites", "gecelore"}
STORY_DELAY_MINUTES = 25
STORY_COOLDOWN_HOURS = 6


def log(msg: str, level: str = "INFO") -> None:
    ts = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    line = f"[{ts}] [{level}] {msg}"
    print(line, flush=True)
    try:
        with open(LOG_DIR / "autopilot.log", "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass


def load_env_file(path: Path) -> dict:
    env = {}
    if not path.exists():
        return env
    for raw in path.read_text(encoding="utf-8", errors="ignore").splitlines():
        s = raw.strip()
        if not s or s.startswith("#") or "=" not in s:
            continue
        k, v = s.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def load_config() -> dict:
    cfg = {}
    cfg.update(load_env_file(SECRETS_DIR / "autopilot.env"))
    cfg.update(load_env_file(SECRETS_DIR / "instagram.env"))
    for k in [
        "NC_URL", "NC_USER", "NC_APP_PASS",
        "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID",
        "TG_BOT_TOKEN", "TG_CHAT_ID",
        "SOCIAL_TG_BOT_TOKEN",
    ]:
        if os.environ.get(k):
            cfg[k] = os.environ[k]
    # Normalize Telegram keys (support both TG_* and TELEGRAM_*)
    cfg["TG_TOKEN"] = (
        cfg.get("SOCIAL_TG_BOT_TOKEN")
        or cfg.get("TELEGRAM_BOT_TOKEN")
        or cfg.get("TG_BOT_TOKEN")
        or ""
    )
    cfg["TG_CHAT"] = cfg.get("TELEGRAM_CHAT_ID") or cfg.get("TG_CHAT_ID") or ""
    return cfg


def read_json_safe(path: Path, default: dict) -> dict:
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        pass
    return dict(default)


def write_json_safe(path: Path, payload: dict) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


# ---------------------------------------------------------------------------
# Nextcloud WebDAV + OCS Helpers
# ---------------------------------------------------------------------------

def nc_auth_header(cfg: dict) -> str:
    raw = f"{cfg['NC_USER']}:{cfg['NC_APP_PASS']}".encode("utf-8")
    return "Basic " + base64.b64encode(raw).decode("ascii")


def webdav_url(cfg: dict, rel_path: str) -> str:
    base = cfg["NC_URL"].rstrip("/")
    user = urllib.parse.quote(cfg["NC_USER"])
    encoded = "/".join(urllib.parse.quote(seg) for seg in rel_path.strip("/").split("/") if seg)
    return f"{base}/remote.php/dav/files/{user}/{encoded}"


def webdav_list_dirs(cfg: dict, rel_path: str) -> list[str]:
    url = webdav_url(cfg, rel_path) + "/"
    req = urllib.request.Request(
        url,
        method="PROPFIND",
        headers={
            "Authorization": nc_auth_header(cfg),
            "Depth": "1",
            "Content-Type": "application/xml",
        },
        data=b'<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
    )
    with urllib.request.urlopen(req, timeout=20) as resp:
        xml_data = resp.read()
    root = ET.fromstring(xml_data)
    ns = {"d": "DAV:"}
    dirs = []
    target_norm = "/" + rel_path.strip("/")
    for r in root.findall("d:response", ns):
        href = urllib.parse.unquote(r.findtext("d:href", "", ns)).rstrip("/")
        is_col = r.find(".//d:resourcetype/d:collection", ns) is not None
        if not is_col:
            continue
        name = href.split("/")[-1]
        if not name or href.endswith(target_norm) or name.startswith(".") or name == "_YAYINLANDI":
            continue
        dirs.append(name)
    return sorted(dirs)


def webdav_get_json(cfg: dict, rel_path: str) -> dict | None:
    try:
        req = urllib.request.Request(
            webdav_url(cfg, rel_path),
            headers={"Authorization": nc_auth_header(cfg)},
        )
        with urllib.request.urlopen(req, timeout=15) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def webdav_put_json(cfg: dict, rel_path: str, payload: dict) -> None:
    data = json.dumps(payload, ensure_ascii=False, indent=2).encode("utf-8")
    req = urllib.request.Request(
        webdav_url(cfg, rel_path),
        method="PUT",
        data=data,
        headers={
            "Authorization": nc_auth_header(cfg),
            "Content-Type": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=20):
        pass


def webdav_move(cfg: dict, src_rel: str, dst_rel: str) -> None:
    req = urllib.request.Request(
        webdav_url(cfg, src_rel),
        method="MOVE",
        headers={
            "Authorization": nc_auth_header(cfg),
            "Destination": webdav_url(cfg, dst_rel),
            "Overwrite": "T",
        },
    )
    with urllib.request.urlopen(req, timeout=30):
        pass


def ocs_create_temp_share(cfg: dict, nc_path: str) -> tuple[str, str]:
    base = cfg["NC_URL"].rstrip("/")
    url = f"{base}/ocs/v2.php/apps/files_sharing/api/v1/shares?format=json"
    body = urllib.parse.urlencode({
        "path": "/" + nc_path.lstrip("/"),
        "shareType": "3",
        "permissions": "1",
    }).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=body,
        method="POST",
        headers={
            "Authorization": nc_auth_header(cfg),
            "OCS-APIRequest": "true",
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        data = json.loads(resp.read().decode("utf-8"))["ocs"]["data"]
    share_id = str(data["id"])
    dl_url = data["url"].rstrip("/") + "/download"
    return share_id, dl_url


def ocs_delete_share(cfg: dict, share_id: str) -> None:
    base = cfg["NC_URL"].rstrip("/")
    url = f"{base}/ocs/v2.php/apps/files_sharing/api/v1/shares/{share_id}?format=json"
    req = urllib.request.Request(
        url,
        method="DELETE",
        headers={
            "Authorization": nc_auth_header(cfg),
            "OCS-APIRequest": "true",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=15):
            pass
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Telegram @d8el_bot Helpers + One-Click Inline Keyboard Approval
# ---------------------------------------------------------------------------

def tg_api(cfg: dict, method: str, payload: dict) -> dict | None:
    tok = cfg.get("TG_TOKEN")
    if not tok:
        return None
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{tok}/{method}",
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15) as resp:
        return json.loads(resp.read().decode("utf-8"))


def tg_notify(cfg: dict, text: str, reply_markup: dict | None = None) -> dict | None:
    cid = cfg.get("TG_CHAT")
    if not cfg.get("TG_TOKEN") or not cid:
        return None
    try:
        body = {
            "chat_id": cid,
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }
        if reply_markup:
            body["reply_markup"] = reply_markup
        return tg_api(cfg, "sendMessage", body)
    except Exception as exc:
        log(f"Telegram notify error: {exc}", "WARN")
        return None


def short_folder_id(folder: str) -> str:
    return hashlib.md5(folder.encode("utf-8")).hexdigest()[:10]


def notify_new_queue_items(cfg: dict, folders: list[str]) -> int:
    """Send Telegram @d8el_bot Inline Keyboard approval card for new queue items."""
    if not cfg.get("TG_TOKEN") or not cfg.get("TG_CHAT"):
        return 0
    state = read_json_safe(TG_STATE_FILE, {"last_update_id": 0, "notified": {}, "sid_map": {}})
    notified = state.setdefault("notified", {})
    sid_map = state.setdefault("sid_map", {})
    sent = 0

    for folder in folders:
        sid = short_folder_id(folder)
        sid_map[sid] = folder
        if folder in notified:
            continue
        post = webdav_get_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json")
        if not post:
            continue
        status = post.get("status", "queued")
        if status not in ("pending_approval", "queued"):
            notified[folder] = dt.datetime.now().isoformat()
            continue

        ch = str(post.get("channel", "")).lstrip("@")
        title = (post.get("title") or folder)[:140]
        pub_at = post.get("publish_at", "Belirtilmedi")
        platform = post.get("platform", "Instagram Reels")
        badge = "🟡 ONAY BEKLİYOR" if status == "pending_approval" else "🕒 KUYRUĞA EKLENDİ"

        caption_txt = (
            f"{badge}\n"
            f"📺 <b>@{ch}</b> · {platform}\n"
            f"🎬 <b>{title}</b>\n"
            f"⏰ Yayın: <code>{pub_at} UTC+3</code>\n"
            f"📁 <code>{folder}</code>"
        )
        kb = {
            "inline_keyboard": [
                [
                    {"text": "✅ Onayla & Zamanla", "callback_data": f"ap:approve:{sid}"},
                    {"text": "⏸️ Duraklat", "callback_data": f"ap:pause:{sid}"},
                ],
                [
                    {"text": "🚀 Şimdi Yayınla", "callback_data": f"ap:now:{sid}"},
                ],
            ]
        }

        covers = (post.get("files") or {}).get("covers") or []
        sent_ok = False
        if covers:
            share_id = None
            try:
                share_id, cov_url = ocs_create_temp_share(cfg, f"{QUEUE_REMOTE}/{folder}/{covers[0]}")
                tg_api(cfg, "sendPhoto", {
                    "chat_id": cfg["TG_CHAT"],
                    "photo": cov_url,
                    "caption": caption_txt,
                    "parse_mode": "HTML",
                    "reply_markup": kb,
                })
                sent_ok = True
            except Exception:
                sent_ok = False
            finally:
                if share_id:
                    ocs_delete_share(cfg, share_id)

        if not sent_ok:
            res = tg_notify(cfg, caption_txt, reply_markup=kb)
            sent_ok = bool(res and res.get("ok"))

        if sent_ok:
            notified[folder] = dt.datetime.now().isoformat()
            sent += 1

    write_json_safe(TG_STATE_FILE, state)
    return sent


def poll_telegram_callbacks(cfg: dict, ig_accounts: dict) -> int:
    """Process one-click Telegram Inline Keyboard callbacks gracefully (safe on 409 conflict)."""
    if not cfg.get("TG_TOKEN"):
        return 0
    state = read_json_safe(TG_STATE_FILE, {"last_update_id": 0, "notified": {}, "sid_map": {}})
    offset = int(state.get("last_update_id", 0)) + 1
    try:
        res = tg_api(cfg, "getUpdates", {
            "offset": offset,
            "timeout": 1,
            "allowed_updates": ["callback_query"],
        })
    except urllib.error.HTTPError as exc:
        if exc.code == 409:
            log("TG callback poll skipped (HTTP 409: another bot poller active on same token).", "INFO")
        else:
            log(f"TG callback poll HTTP error: {exc}", "WARN")
        return 0
    except Exception as exc:
        log(f"TG callback poll error: {exc}", "WARN")
        return 0

    if not res or not res.get("ok"):
        return 0

    handled = 0
    sid_map = state.get("sid_map", {})
    allowed_chat = str(cfg.get("TG_CHAT", ""))

    for upd in res.get("result", []):
        uid = int(upd.get("update_id", 0))
        if uid > int(state.get("last_update_id", 0)):
            state["last_update_id"] = uid
        cb = upd.get("callback_query")
        if not cb:
            continue
        chat_id = str(((cb.get("message") or {}).get("chat") or {}).get("id", ""))
        if allowed_chat and chat_id != allowed_chat:
            continue
        data = str(cb.get("data", ""))
        if not data.startswith("ap:"):
            continue

        parts = data.split(":", 2)
        if len(parts) != 3:
            continue
        _, action, sid = parts
        folder = sid_map.get(sid)
        cb_id = cb.get("id")
        msg_id = (cb.get("message") or {}).get("message_id")

        if not folder:
            try:
                tg_api(cfg, "answerCallbackQuery", {"callback_query_id": cb_id, "text": "Paket artık kuyrukta değil."})
            except Exception:
                pass
            continue

        post = webdav_get_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json")
        if not post:
            try:
                tg_api(cfg, "answerCallbackQuery", {"callback_query_id": cb_id, "text": "post.json bulunamadı."})
            except Exception:
                pass
            continue

        reply_txt = ""
        if action == "approve":
            post["status"] = "queued"
            webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
            reply_txt = f"✅ Onaylandı & Zamanlandı ({post.get('publish_at', '')})"
        elif action == "pause":
            post["status"] = "paused"
            webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
            reply_txt = "⏸️ Paket duraklatıldı."
        elif action == "now":
            try:
                tg_api(cfg, "answerCallbackQuery", {"callback_query_id": cb_id, "text": "🚀 Yayın başlatılıyor..."})
                pub_res = publish_instagram_package(cfg, folder, post, ig_accounts, with_story=True)
                reply_txt = f"🚀 Hemen Yayınlandı! {pub_res.get('permalink', '')}"
            except Exception as exc:
                reply_txt = f"❌ Yayın hatası: {exc}"

        try:
            if action != "now":
                tg_api(cfg, "answerCallbackQuery", {"callback_query_id": cb_id, "text": reply_txt})
            if msg_id and chat_id:
                tg_notify(cfg, f"🎛️ <b>Telegram Kumanda</b>\n📁 <code>{folder}</code>\n{reply_txt}")
        except Exception:
            pass
        log(f"Telegram inline action '{action}' applied to {folder}: {reply_txt}", "OK")
        handled += 1

    write_json_safe(TG_STATE_FILE, state)
    return handled


# ---------------------------------------------------------------------------
# Instagram Graph API v27.0
# ---------------------------------------------------------------------------

def load_ig_accounts() -> dict:
    p = SECRETS_DIR / "instagram_permanent_tokens.json"
    if not p.exists():
        return {}
    raw = json.loads(p.read_text(encoding="utf-8"))
    by_user = {}
    for ig_id, info in raw.items():
        uname = str(info.get("username", "")).lower().lstrip("@")
        tok = info.get("page_access_token") or info.get("access_token")
        if uname and tok:
            by_user[uname] = {
                "ig_id": ig_id,
                "token": tok,
                "username": uname,
                "page_id": str(info.get("page_id") or ""),
            }
    return by_user


def resolve_platform(post: dict) -> str:
    """Resolve platform string from platform, format, or platforms[] list."""
    raw = post.get("platform") or post.get("format") or ""
    if not raw:
        plats = post.get("platforms") or []
        if isinstance(plats, list):
            raw = ",".join(str(p) for p in plats if p)
        else:
            raw = str(plats)
    return str(raw).strip().lower()


def publish_facebook_video_via_url(
    page_id: str,
    token: str,
    video_url: str,
    title: str = "",
    description: str = "",
) -> dict:
    """Cross-post vertical/horizontal video to linked Facebook Page via /{page_id}/videos."""
    if not page_id:
        raise RuntimeError("Facebook page_id tanimli degil.")
    params = {
        "file_url": video_url,
        "description": description,
        "access_token": token,
    }
    if title:
        params["title"] = title[:100]
    log(f"FB Page cross-post starting for page_id={page_id}...")
    res = graph_post(f"{page_id}/videos", params)
    fb_id = str(res.get("id", ""))
    log(f"FB Page PUBLISHED OK! page_id={page_id} fb_video_id={fb_id}", "OK")
    return {"fb_id": fb_id}


def graph_post(endpoint: str, params: dict) -> dict:
    data = urllib.parse.urlencode(params).encode("utf-8")
    req = urllib.request.Request(f"{GRAPH_API}/{endpoint.lstrip('/')}", data=data, method="POST")
    with urllib.request.urlopen(req, timeout=45) as resp:
        return json.loads(resp.read().decode("utf-8"))


def graph_get(endpoint: str, params: dict) -> dict:
    q = urllib.parse.urlencode(params)
    req = urllib.request.Request(f"{GRAPH_API}/{endpoint.lstrip('/')}?{q}")
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))


def wait_container(container_id: str, token: str, max_tries: int = 45) -> bool:
    for _ in range(max_tries):
        st = graph_get(container_id, {"fields": "status_code", "access_token": token}).get("status_code")
        if st == "FINISHED":
            return True
        if st in ("ERROR", "EXPIRED"):
            return False
        time.sleep(4)
    return False


def _load_story_state() -> dict:
    if not STORY_STATE_FILE.exists():
        return {}
    try:
        return json.loads(STORY_STATE_FILE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def can_publish_story(ch: str, now: dt.datetime, force: bool = False) -> tuple[bool, str]:
    if force:
        return True, "forced"
    if ch == "gecelore" and not (now.hour >= 21 or now.hour < 1):
        return False, "gecelore daytime guard (only 21:00-00:59)"
    state = _load_story_state()
    last_ts = state.get(ch)
    if last_ts:
        try:
            last_dt = dt.datetime.strptime(last_ts, "%Y-%m-%d %H:%M:%S")
            elapsed_h = (now - last_dt).total_seconds() / 3600.0
            if elapsed_h < STORY_COOLDOWN_HOURS:
                return False, f"cooldown active ({elapsed_h:.1f}h < {STORY_COOLDOWN_HOURS}h)"
        except Exception:
            pass
    return True, "ok"


def record_story_published(ch: str, now: dt.datetime) -> None:
    state = _load_story_state()
    state[ch] = now.strftime("%Y-%m-%d %H:%M:%S")
    try:
        STORY_STATE_FILE.write_text(json.dumps(state, ensure_ascii=False, indent=2), encoding="utf-8")
    except Exception as exc:
        log(f"Story state save warn: {exc}", "WARN")


def publish_instagram_story(
    cfg: dict,
    folder: str,
    post: dict,
    ig_accounts: dict,
    media_name: str,
    archive_after: bool = True,
) -> dict:
    ch = str(post.get("channel", "")).lower().lstrip("@")
    acc = ig_accounts.get(ch)
    if not acc:
        raise RuntimeError(f"IG account token not found for @{ch}")

    shares = []
    try:
        sid_s, s_url = ocs_create_temp_share(cfg, f"{QUEUE_REMOTE}/{folder}/{media_name}")
        shares.append(sid_s)
        is_image = media_name.lower().endswith((".jpg", ".jpeg", ".png"))
        params = {
            "media_type": "STORIES",
            "image_url" if is_image else "video_url": s_url,
            "access_token": acc["token"],
        }
        log(f"IG STORIES container creating for @{ch} ({folder}/{media_name})...")
        sc = graph_post(f"{acc['ig_id']}/media", params)
        if not wait_container(sc["id"], acc["token"]):
            raise RuntimeError(f"Meta Story transcode failed for container {sc['id']}")
        pub = graph_post(f"{acc['ig_id']}/media_publish", {"creation_id": sc["id"], "access_token": acc["token"]})
        story_id = pub.get("id", "")
        now = dt.datetime.now()
        record_story_published(ch, now)

        post["story_published"] = True
        post["ig_story_media_id"] = story_id
        post["story_published_at_actual"] = now.strftime("%Y-%m-%d %H:%M:%S")
        if archive_after:
            post["status"] = "published"
        webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
        if archive_after:
            webdav_move(cfg, f"{QUEUE_REMOTE}/{folder}", f"{ARCHIVE_REMOTE}/{folder}")

        tg_notify(
            cfg,
            f"✨ <b>Instagram Story Otomatik Yayınlandı (Proxmox LXC)!</b>\n"
            f"📸 Hesap: @{ch}\n🎬 Paket: <code>{folder}</code>\n"
            f"📎 Dosya: <code>{media_name}</code>"
        )
        log(f"STORY PUBLISHED OK @{ch} ({folder}/{media_name}) id={story_id}", "OK")
        return {"ok": True, "story_id": story_id}
    finally:
        for sid in shares:
            ocs_delete_share(cfg, sid)


def publish_instagram_package(cfg: dict, folder: str, post: dict, ig_accounts: dict, with_story: bool = True) -> dict:
    ch = str(post.get("channel", "")).lower().lstrip("@")
    acc = ig_accounts.get(ch)
    if not acc:
        raise RuntimeError(f"IG account token not found for @{ch}")

    platform = resolve_platform(post)
    files = post.get("files") or {}
    is_story_only = "story" in platform and "reels" not in platform
    if is_story_only:
        covers = files.get("covers") or []
        media_name = files.get("story") or files.get("video") or (covers[0] if covers else "video.mp4")
        return publish_instagram_story(cfg, folder, post, ig_accounts, media_name, archive_after=True)

    vid_name = files.get("video") or "video.mp4"
    covers = files.get("covers") or []
    cover_name = covers[0] if covers else None
    story_name = files.get("story") if with_story else None
    caption = (post.get("instagram_caption") or post.get("description") or post.get("title") or "").strip()

    shares = []
    try:
        sid_v, vid_url = ocs_create_temp_share(cfg, f"{QUEUE_REMOTE}/{folder}/{vid_name}")
        shares.append(sid_v)
        params = {
            "media_type": "REELS",
            "video_url": vid_url,
            "caption": caption,
            "share_to_feed": "true",
            "access_token": acc["token"],
        }
        if cover_name:
            sid_c, cov_url = ocs_create_temp_share(cfg, f"{QUEUE_REMOTE}/{folder}/{cover_name}")
            shares.append(sid_c)
            params["cover_url"] = cov_url

        raw_tags = post.get("user_tags") or []
        if raw_tags:
            formatted_tags = []
            for item in raw_tags:
                if isinstance(item, dict) and item.get("username"):
                    uname = str(item["username"]).strip().lstrip("@")
                    if uname:
                        formatted_tags.append({
                            "username": uname,
                            "x": float(item.get("x", 0.5)),
                            "y": float(item.get("y", 0.5)),
                        })
                elif isinstance(item, str) and item.strip():
                    formatted_tags.append({"username": item.strip().lstrip("@")})
            if formatted_tags:
                params["user_tags"] = json.dumps(formatted_tags)

        raw_collabs = post.get("collaborators") or []
        if raw_collabs:
            clean_collabs = [str(u).strip().lstrip("@") for u in raw_collabs if str(u).strip()]
            if clean_collabs:
                params["collaborators"] = json.dumps(clean_collabs[:3])

        log(f"IG REELS container creating for @{ch} ({folder})...")
        c_res = graph_post(f"{acc['ig_id']}/media", params)
        cid = c_res["id"]
        if not wait_container(cid, acc["token"]):
            raise RuntimeError(f"Meta transcode failed for container {cid}")

        pub = graph_post(f"{acc['ig_id']}/media_publish", {"creation_id": cid, "access_token": acc["token"]})
        media_id = pub["id"]
        perma = graph_get(media_id, {"fields": "permalink", "access_token": acc["token"]}).get("permalink", "")

        # Optional Facebook Page video cross-post using the same active temp share URL
        fb_res = None
        fb_page_id = acc.get("page_id", "")
        if fb_page_id and post.get("crosspost_facebook", True):
            try:
                fb_title = str(post.get("title") or "").strip()
                fb_res = publish_facebook_video_via_url(
                    fb_page_id, acc["token"], vid_url, title=fb_title, description=caption
                )
            except Exception as fbe:
                log(f"FB Page cross-post WARN (@{ch}, IG succeeded): {fbe}", "WARN")

        now_ts = dt.datetime.now()
        allow_delayed_story = bool(story_name) and (ch in STORY_ENABLED_CHANNELS or bool(post.get("force_story")))
        story_scheduled_at = None

        post["ig_published"] = True
        post["ig_media_id"] = media_id
        post["ig_permalink"] = perma
        post["published_at_actual"] = now_ts.strftime("%Y-%m-%d %H:%M:%S")
        if fb_res and fb_res.get("fb_id"):
            post["fb_published"] = True
            post["fb_media_id"] = fb_res["fb_id"]
            post["fb_published_at"] = now_ts.strftime("%Y-%m-%d %H:%M:%S")

        if allow_delayed_story:
            delay_min = int(post.get("story_delay_minutes", STORY_DELAY_MINUTES))
            story_scheduled_at = post.get("story_publish_at") or (
                now_ts + dt.timedelta(minutes=delay_min)
            ).strftime("%Y-%m-%d %H:%M")
            post["story_publish_at"] = story_scheduled_at
            post["status"] = "story_pending"
            webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
        else:
            post["status"] = "published"
            webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
            webdav_move(cfg, f"{QUEUE_REMOTE}/{folder}", f"{ARCHIVE_REMOTE}/{folder}")

        story_label = f"Planlandı ({story_scheduled_at})" if story_scheduled_at else "Kapalı"
        fb_line = f"\n📘 Facebook: Yayınlandı (ID: <code>{fb_res['fb_id']}</code>)" if (fb_res and fb_res.get("fb_id")) else ""
        tg_notify(
            cfg,
            f"✅ <b>Instagram Reels Otomatik Yayınlandı (Proxmox LXC)!</b>\n"
            f"📸 Hesap: @{ch}\n🎬 Paket: <code>{folder}</code>\n"
            f"🖼️ Kapak: {'Evet' if cover_name else 'Hayır'} | ✨ Story: {story_label}{fb_line}\n"
            f"🔗 {perma}"
        )
        log(f"PUBLISHED OK @{ch} -> {perma} (story={story_label}, fb={fb_res['fb_id'] if fb_res else 'skip'})", "OK")
        return {"ok": True, "media_id": media_id, "permalink": perma, "story_scheduled_at": story_scheduled_at, "fb_id": fb_res["fb_id"] if fb_res else ""}
    finally:
        for sid in shares:
            ocs_delete_share(cfg, sid)


# ---------------------------------------------------------------------------
# YouTube Data API v3 (Pure urllib OAuth2 Refresh — Zero pip deps)
# ---------------------------------------------------------------------------

def load_yt_client() -> tuple[str, str] | None:
    p = SECRETS_DIR / "client_secret.json"
    if not p.exists():
        return None
    raw = json.loads(p.read_text(encoding="utf-8"))
    block = raw.get("installed") or raw.get("web") or raw
    cid = block.get("client_id")
    csec = block.get("client_secret")
    if cid and csec:
        return cid, csec
    return None


def get_yt_access_token(channel_key: str) -> str | None:
    tok_path = SECRETS_DIR / f"token_upload_{channel_key}.json"
    if not tok_path.exists():
        return None
    tok = json.loads(tok_path.read_text(encoding="utf-8"))
    now_ts = time.time()
    expires_at = float(tok.get("expires_at") or 0)
    if tok.get("access_token") and expires_at > now_ts + 120:
        return tok["access_token"]

    refresh_tok = tok.get("refresh_token")
    client = load_yt_client()
    if not refresh_tok or not client:
        return tok.get("access_token")

    cid, csec = client
    body = urllib.parse.urlencode({
        "client_id": cid,
        "client_secret": csec,
        "refresh_token": refresh_tok,
        "grant_type": "refresh_token",
    }).encode("utf-8")
    req = urllib.request.Request("https://oauth2.googleapis.com/token", data=body, method="POST")
    with urllib.request.urlopen(req, timeout=20) as resp:
        refreshed = json.loads(resp.read().decode("utf-8"))
    tok["access_token"] = refreshed["access_token"]
    tok["expires_in"] = int(refreshed.get("expires_in", 3600))
    tok["expires_at"] = now_ts + tok["expires_in"]
    tok_path.write_text(json.dumps(tok, indent=2), encoding="utf-8")
    return tok["access_token"]


def yt_get(endpoint: str, params: dict, access_token: str) -> dict:
    q = urllib.parse.urlencode(params)
    req = urllib.request.Request(
        f"{YT_API}/{endpoint.lstrip('/')}?{q}",
        headers={"Authorization": f"Bearer {access_token}"},
    )
    with urllib.request.urlopen(req, timeout=25) as resp:
        return json.loads(resp.read().decode("utf-8"))


def parse_iso_duration_sec(dur: str) -> int:
    m = re.match(r"PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?", dur or "")
    if not m:
        return 0
    return int(m.group(1) or 0) * 3600 + int(m.group(2) or 0) * 60 + int(m.group(3) or 0)


def fetch_yt_channel_stats(channel_key: str) -> dict | None:
    token = get_yt_access_token(channel_key)
    if not token:
        return None
    ch_res = yt_get("channels", {"part": "snippet,statistics,contentDetails", "mine": "true"}, token)
    items = ch_res.get("items") or []
    if not items:
        return None
    ch = items[0]
    snip = ch.get("snippet", {})
    stat = ch.get("statistics", {})
    uploads_pl = ((ch.get("contentDetails") or {}).get("relatedPlaylists") or {}).get("uploads")

    recent = []
    if uploads_pl:
        pl_res = yt_get("playlistItems", {"part": "contentDetails", "playlistId": uploads_pl, "maxResults": "8"}, token)
        vids = [it["contentDetails"]["videoId"] for it in pl_res.get("items", []) if it.get("contentDetails", {}).get("videoId")]
        if vids:
            v_res = yt_get("videos", {"part": "snippet,statistics,contentDetails", "id": ",".join(vids)}, token)
            for v in v_res.get("items", []):
                vs = v.get("statistics", {})
                vsn = v.get("snippet", {})
                dur_s = parse_iso_duration_sec((v.get("contentDetails") or {}).get("duration", ""))
                recent.append({
                    "id": v["id"],
                    "title": vsn.get("title", ""),
                    "published_at": vsn.get("publishedAt", ""),
                    "views": int(vs.get("viewCount", 0)),
                    "likes": int(vs.get("likeCount", 0)),
                    "comments": int(vs.get("commentCount", 0)),
                    "duration_sec": dur_s,
                    "is_short": dur_s > 0 and dur_s <= 65,
                    "url": f"https://youtu.be/{v['id']}",
                })

    return {
        "title": snip.get("title", channel_key),
        "handle": snip.get("customUrl", f"@{channel_key}"),
        "subscribers": int(stat.get("subscriberCount", 0)),
        "total_views": int(stat.get("viewCount", 0)),
        "video_count": int(stat.get("videoCount", 0)),
        "recent": recent,
    }


# ---------------------------------------------------------------------------
# Format Classification, 48h A/B Winner Detector & Shorts-to-Long Radar
# ---------------------------------------------------------------------------

def detect_format_style(channel: str, text: str) -> str:
    low = (text or "").lower()
    if channel == "dalamanairportsuites":
        if any(k in low for k in ["komisyon", "fiş", "fatura", "booking", "airbnb", "direkt"]):
            return "Vox Fiş & Fiyat"
        if any(k in low for k in ["rota", "göcek", "sarsala", "sarıgerme", "kartpostal", "3 gizli"]):
            return "Stop-Motion Kartpostal"
        if any(k in low for k in ["5 dk", "gece", "havaliman", "uçuş", "keybox", "dlm"]):
            return "Gece POV & Harita"
        return "Dalaman Genel"
    if channel == "gecelore":
        if any(k in low for k in ["merkür", "karadelik", "sagittarius", "uzay", "gezegen", "nasa", "eso", "james webb"]):
            return "3D Kozmik Uzay"
        if any(k in low for k in ["kirke", "mitoloji", "iksir", "tanrı", "homeros", "odysseia"]):
            return "Mitoloji Anlatı"
        return "Gece Lore Genel"
    if channel == "golgesiber":
        if any(k in low for k in ["chatgpt", "yapay zeka", "gizlilik", "iban", "masak", "ses klonlama", "wifi", "evil twin"]):
            return "Vox Dijital Uyarı"
        if any(k in low for k in ["xz", "notpetya", "wannacry", "mitnick", "arka kapı", "cvss", "hacker"]):
            return "Siber Belgesel"
        if any(k in low for k in ["opnsense", "zfs", "proxmox", "sunucu", "waf", "homelab"]):
            return "Homelab & Perde Arkası"
        return "GölgeSiber Genel"
    return "Genel"


def fetch_reel_insights(media_id: str, token: str) -> dict:
    out = {"views": 0, "reach": 0, "shares": 0, "saved": 0}
    try:
        res = graph_get(f"{media_id}/insights", {
            "metric": "views,reach,shares,saved",
            "access_token": token,
        })
        for item in res.get("data", []):
            name = item.get("name")
            vals = item.get("values") or []
            if name in out and vals:
                out[name] = int(vals[0].get("value", 0))
    except Exception:
        pass
    return out


def refresh_all_analytics(cfg: dict, ig_accounts: dict) -> dict:
    now_utc = dt.datetime.now(dt.timezone.utc)
    result = {
        "updated_at": dt.datetime.now().isoformat(),
        "instagram": {},
        "youtube": {},
        "ab_winners": {},
        "shorts_to_long_radar": [],
    }

    # 1. Instagram 3 Accounts + Reel Insights + A/B Winner + Shorts-to-Long
    for uname, acc in ig_accounts.items():
        try:
            prof = graph_get(acc["ig_id"], {
                "fields": "username,followers_count,media_count",
                "access_token": acc["token"],
            })
            media = graph_get(f"{acc['ig_id']}/media", {
                "fields": "id,caption,media_type,timestamp,permalink,like_count,comments_count",
                "limit": "12",
                "access_token": acc["token"],
            }).get("data", [])

            enriched = []
            format_buckets: dict[str, dict] = {}

            for m in media[:8]:
                ins = fetch_reel_insights(m["id"], acc["token"]) if m.get("media_type") == "VIDEO" else {"views": 0, "reach": 0, "shares": 0, "saved": 0}
                ts_str = m.get("timestamp", "")
                age_hours = 0.0
                try:
                    t_dt = dt.datetime.strptime(ts_str.replace("+0000", "Z"), "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=dt.timezone.utc)
                    age_hours = (now_utc - t_dt).total_seconds() / 3600.0
                except Exception:
                    pass

                fmt = detect_format_style(uname, m.get("caption", ""))
                likes = int(m.get("like_count", 0))
                comments = int(m.get("comments_count", 0))
                views = ins["views"]
                reach = ins["reach"]
                shares = ins["shares"]
                saved = ins["saved"]
                shares_rate = round((shares / reach) * 100.0, 2) if reach > 0 else 0.0
                score = views + (shares * 25) + (saved * 15) + (likes * 5) + (comments * 8)

                item_data = {
                    "id": m["id"],
                    "caption_short": ((m.get("caption") or "").splitlines() or [""])[0][:90],
                    "media_type": m.get("media_type"),
                    "timestamp": ts_str,
                    "age_hours": round(age_hours, 1),
                    "verified_48h": age_hours >= 48.0,
                    "permalink": m.get("permalink", ""),
                    "format": fmt,
                    "likes": likes,
                    "comments": comments,
                    "views": views,
                    "reach": reach,
                    "shares": shares,
                    "saved": saved,
                    "shares_rate": shares_rate,
                    "score": score,
                }
                enriched.append(item_data)

                if m.get("media_type") == "VIDEO":
                    b = format_buckets.setdefault(fmt, {"count": 0, "total_score": 0, "views": 0, "shares": 0, "saved": 0, "verified_48h": False})
                    b["count"] += 1
                    b["total_score"] += score
                    b["views"] += views
                    b["shares"] += shares
                    b["saved"] += saved
                    if age_hours >= 48.0:
                        b["verified_48h"] = True

                    # Shorts-to-Long Documentary Radar (AGENTS.md Rule 9)
                    if uname in ("gecelore", "golgesiber") and (shares_rate >= 1.5 or views >= 250 or score >= 300):
                        reason = []
                        if shares_rate >= 1.5:
                            reason.append(f"DM Paylaşım %{shares_rate}")
                        if views >= 250:
                            reason.append(f"{views} izlenme")
                        if saved >= 5:
                            reason.append(f"{saved} kaydetme")
                        result["shorts_to_long_radar"].append({
                            "channel": uname,
                            "platform": "Instagram Reels",
                            "title": item_data["caption_short"] or m["id"],
                            "format": fmt,
                            "views": views,
                            "shares": shares,
                            "shares_rate": shares_rate,
                            "score": score,
                            "permalink": item_data["permalink"],
                            "reason": " · ".join(reason) or f"Skor {score}",
                        })

            if format_buckets:
                ranked = sorted(
                    (
                        {
                            "format": k,
                            "avg_score": round(v["total_score"] / max(v["count"], 1), 1),
                            "views": v["views"],
                            "shares": v["shares"],
                            "saved": v["saved"],
                            "count": v["count"],
                            "verified_48h": v["verified_48h"],
                        }
                        for k, v in format_buckets.items()
                    ),
                    key=lambda x: x["avg_score"],
                    reverse=True,
                )
                result["ab_winners"][uname] = {
                    "winner": ranked[0],
                    "breakdown": ranked,
                }

            result["instagram"][uname] = {
                "followers": prof.get("followers_count", 0),
                "media_count": prof.get("media_count", 0),
                "recent": enriched[:6],
            }
        except Exception as exc:
            log(f"IG analytics warn @{uname}: {exc}", "WARN")

    # 2. YouTube 2 Channels (@gecelore, @golgesiber)
    for yt_ch in ("gecelore", "golgesiber"):
        try:
            yt_data = fetch_yt_channel_stats(yt_ch)
            if yt_data:
                result["youtube"][yt_ch] = yt_data
                for v in yt_data.get("recent", []):
                    if v.get("is_short") and (v.get("views", 0) >= 300 or v.get("likes", 0) >= 15):
                        result["shorts_to_long_radar"].append({
                            "channel": yt_ch,
                            "platform": "YouTube Shorts",
                            "title": v["title"][:90],
                            "format": detect_format_style(yt_ch, v["title"]),
                            "views": v["views"],
                            "shares": 0,
                            "shares_rate": 0.0,
                            "score": v["views"] + v["likes"] * 10,
                            "permalink": v["url"],
                            "reason": f"{v['views']} YT izlenme · {v['likes']} beğeni",
                        })
        except Exception as exc:
            log(f"YouTube analytics warn @{yt_ch}: {exc}", "WARN")

    result["shorts_to_long_radar"] = sorted(result["shorts_to_long_radar"], key=lambda x: x["score"], reverse=True)[:8]
    write_json_safe(ANALYTICS_FILE, result)
    log(f"5-Channel analytics refreshed (IG={len(result['instagram'])}, YT={len(result['youtube'])}, Radar={len(result['shorts_to_long_radar'])})", "OK")
    return result


# ---------------------------------------------------------------------------
# Proactive Token & Overdue Publish Health Watchdog
# ---------------------------------------------------------------------------

def send_dedup_alert(cfg: dict, key: str, message: str, cooldown_hours: float = 2.0) -> None:
    alerts = read_json_safe(HEALTH_ALERTS_FILE, {})
    now_ts = time.time()
    last_ts = float(alerts.get(key, 0))
    if now_ts - last_ts < cooldown_hours * 3600:
        return
    tg_notify(cfg, message)
    alerts[key] = now_ts
    write_json_safe(HEALTH_ALERTS_FILE, alerts)


def run_health_check(cfg: dict, ig_accounts: dict, folders: list[str] | None = None) -> dict:
    checks = []
    overdue = []
    overall = "ok"

    # 1. Nextcloud WebDAV check
    try:
        if folders is None:
            folders = webdav_list_dirs(cfg, QUEUE_REMOTE)
        checks.append({"service": "Nextcloud WebDAV", "status": "ok", "detail": f"{len(folders)} aktif klasör"})
    except Exception as exc:
        overall = "critical"
        checks.append({"service": "Nextcloud WebDAV", "status": "error", "detail": str(exc)[:120]})
        send_dedup_alert(cfg, "nc_webdav", f"🚨 <b>Sağlık Alarmı: Nextcloud WebDAV Düştü!</b>\nHata: <code>{exc}</code>")

    # 2. Instagram 3 Tokens check (lightweight, cached 30 min)
    prev_health = read_json_safe(HEALTH_FILE, {})
    last_tok_check = float(prev_health.get("token_checked_ts", 0))
    now_ts = time.time()
    do_deep_token_check = (now_ts - last_tok_check) > 1800

    if do_deep_token_check:
        for uname, acc in ig_accounts.items():
            try:
                graph_get(acc["ig_id"], {"fields": "username", "access_token": acc["token"]})
                checks.append({"service": f"IG @{uname}", "status": "ok", "detail": "Token geçerli"})
            except Exception as exc:
                overall = "critical"
                checks.append({"service": f"IG @{uname}", "status": "error", "detail": str(exc)[:100]})
                send_dedup_alert(cfg, f"ig_{uname}", f"🚨 <b>Token Alarmı: Instagram @{uname}</b>\nMeta Graph API yanıt vermiyor: <code>{exc}</code>")

        for yt_ch in ("gecelore", "golgesiber"):
            tok_path = SECRETS_DIR / f"token_upload_{yt_ch}.json"
            if not tok_path.exists():
                checks.append({"service": f"YT @{yt_ch}", "status": "warn", "detail": "Token henüz aktarılmadı"})
                if overall == "ok":
                    overall = "warn"
            else:
                try:
                    tok = get_yt_access_token(yt_ch)
                    if tok:
                        checks.append({"service": f"YT @{yt_ch}", "status": "ok", "detail": "OAuth2 aktif"})
                    else:
                        raise RuntimeError("Boş access_token")
                except Exception as exc:
                    overall = "critical"
                    checks.append({"service": f"YT @{yt_ch}", "status": "error", "detail": str(exc)[:100]})
                    send_dedup_alert(cfg, f"yt_{yt_ch}", f"🚨 <b>Token Alarmı: YouTube @{yt_ch}</b>\nOAuth yenileme hatası: <code>{exc}</code>")
    else:
        for c in prev_health.get("checks", []):
            if c.get("service", "").startswith(("IG @", "YT @")):
                checks.append(c)
                if c.get("status") == "error":
                    overall = "critical"
                elif c.get("status") == "warn" and overall == "ok":
                    overall = "warn"

    # 3. Overdue queued posts (> 15 min past publish_at)
    now_dt = dt.datetime.now()
    for folder in (folders or []):
        post = webdav_get_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json")
        if not post or post.get("status") not in ("queued", "approved"):
            continue
        platform = str(post.get("platform", "")).lower()
        if "instagram" not in platform and "reels" not in platform:
            continue
        try:
            pub_dt = dt.datetime.strptime(post["publish_at"], "%Y-%m-%d %H:%M")
        except Exception:
            continue
        if (now_dt - pub_dt).total_seconds() > 900:
            overdue.append({"folder": folder, "channel": post.get("channel"), "publish_at": post["publish_at"]})
            if overall == "ok":
                overall = "warn"
            send_dedup_alert(
                cfg,
                f"overdue_{folder}",
                f"⚠️ <b>Geciken Yayın Alarmı (LXC)</b>\n📁 <code>{folder}</code>\n⏰ Planlanan: {post['publish_at']} UTC+3\nDurum: 15 dk geçti, hâlâ kuyrukta!",
            )

    health = {
        "checked_at": dt.datetime.now().isoformat(),
        "token_checked_ts": now_ts if do_deep_token_check else last_tok_check,
        "overall": overall,
        "checks": checks,
        "overdue": overdue,
    }
    write_json_safe(HEALTH_FILE, health)
    return health


# ---------------------------------------------------------------------------
# Weekly Monday 09:30 5-Channel Executive Briefing
# ---------------------------------------------------------------------------

def run_weekly_briefing(cfg: dict, ig_accounts: dict) -> dict:
    analytics = refresh_all_analytics(cfg, ig_accounts)
    ig = analytics.get("instagram", {})
    yt = analytics.get("youtube", {})
    winners = analytics.get("ab_winners", {})
    radar = analytics.get("shorts_to_long_radar", [])

    lines = [
        f"📊 <b>GölgeSiber 5-Kanal Haftalık Karne ({dt.datetime.now().strftime('%d.%m.%Y')})</b>",
        "<i>Proxmox LXC 7/24 Otopilot Otomatik Raporu</i>",
        "",
        "<b>📸 Instagram (3 Hesap):</b>",
    ]
    for ch in ("golgesiber", "gecelore", "dalamanairportsuites"):
        d = ig.get(ch)
        if d:
            w = (winners.get(ch) or {}).get("winner")
            w_txt = f" | 🏆 {w['format']}" if w else ""
            lines.append(f"• <b>@{ch}</b>: {d['followers']} takipçi · {d['media_count']} gönderi{w_txt}")

    lines.append("")
    lines.append("<b>▶️ YouTube (2 Kanal):</b>")
    for ch in ("gecelore", "golgesiber"):
        d = yt.get(ch)
        if d:
            lines.append(f"• <b>@{ch}</b>: {d['subscribers']} abone · {d['total_views']} izlenme · {d['video_count']} video")
        else:
            lines.append(f"• <b>@{ch}</b>: OAuth token bekleniyor")

    if radar:
        lines.append("")
        lines.append("<b>🔥 Uzun Belgesele Büyüt Adayları (Kural 9):</b>")
        for r in radar[:3]:
            lines.append(f"• @{r['channel']} — {r['title'][:55]} ({r['reason']})")

    msg = "\n".join(lines)
    briefing = {
        "generated_at": dt.datetime.now().isoformat(),
        "summary_html": msg,
        "ig_count": len(ig),
        "yt_count": len(yt),
        "radar_count": len(radar),
    }
    write_json_safe(WEEKLY_FILE, briefing)
    tg_notify(cfg, msg)
    log("Weekly 5-channel executive briefing sent to Telegram @d8el_bot.", "OK")
    return briefing


# ---------------------------------------------------------------------------
# Main Dispatch Loop
# ---------------------------------------------------------------------------

def run_dispatch(cfg: dict, force_folder: str | None = None) -> int:
    ig_accounts = load_ig_accounts()

    # 1. Process any Telegram inline button clicks first
    if not force_folder:
        poll_telegram_callbacks(cfg, ig_accounts)

    folders = webdav_list_dirs(cfg, QUEUE_REMOTE)

    # 2. Notify Telegram for any new queue items (with inline keyboard)
    if not force_folder:
        notify_new_queue_items(cfg, folders)

    now = dt.datetime.now()
    published = 0

    for folder in folders:
        if force_folder and force_folder != folder:
            continue
        post = webdav_get_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json")
        if not post:
            continue
        status = str(post.get("status", "queued")).strip().lower()
        if not force_folder and status not in ("queued", "approved", "approved_queued", "story_pending"):
            continue
        platform = resolve_platform(post)
        ch = str(post.get("channel", "")).lower().lstrip("@")

        # Handle delayed Story teasers after Reels already published (+25m anti-flood wave)
        if status == "story_pending":
            story_name = (post.get("files") or {}).get("story")
            if not story_name or post.get("story_published"):
                post["status"] = "published"
                webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
                webdav_move(cfg, f"{QUEUE_REMOTE}/{folder}", f"{ARCHIVE_REMOTE}/{folder}")
                continue
            try:
                story_dt = dt.datetime.strptime(post.get("story_publish_at", ""), "%Y-%m-%d %H:%M")
            except Exception:
                story_dt = now
            if not force_folder and story_dt > now:
                continue
            allowed, reason = can_publish_story(ch, now, force=bool(force_folder))
            if not allowed:
                if (now - story_dt).total_seconds() > 43200:
                    post["status"] = "published"
                    post["story_skipped_reason"] = reason
                    webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
                    webdav_move(cfg, f"{QUEUE_REMOTE}/{folder}", f"{ARCHIVE_REMOTE}/{folder}")
                    log(f"Archived stale pending Story ({folder}): {reason}", "WARN")
                else:
                    log(f"Delayed Story deferred ({folder}): {reason}", "INFO")
                continue
            try:
                publish_instagram_story(cfg, folder, post, ig_accounts, story_name, archive_after=True)
                published += 1
            except Exception as exc:
                log(f"Delayed Story ERROR ({folder}): {exc}", "ERROR")
                tg_notify(cfg, f"⚠️ <b>Gecikmeli Story Hatası (LXC)</b>\nPaket: <code>{folder}</code>\nHata: {exc}")
            continue

        if "instagram" not in platform and "reels" not in platform:
            # Auto-archive YouTube-only packages 2 hours after their scheduled publish_at
            if not force_folder and "youtube" in platform:
                try:
                    yt_dt = dt.datetime.strptime(post["publish_at"], "%Y-%m-%d %H:%M")
                    if (now - yt_dt).total_seconds() >= 7200:
                        post["status"] = "published"
                        post["archived_at_auto"] = now.strftime("%Y-%m-%d %H:%M:%S")
                        webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
                        webdav_move(cfg, f"{QUEUE_REMOTE}/{folder}", f"{ARCHIVE_REMOTE}/{folder}")
                        log(f"Auto-archived YouTube-only package after publish: {folder}", "OK")
                except Exception as exc:
                    log(f"YT auto-archive warn ({folder}): {exc}", "WARN")
            continue

        if not force_folder:
            try:
                pub_dt = dt.datetime.strptime(post["publish_at"], "%Y-%m-%d %H:%M")
            except Exception:
                continue
            if pub_dt > now:
                continue
            if "story" in platform and "reels" not in platform:
                allowed, reason = can_publish_story(ch, now, force=False)
                if not allowed:
                    log(f"Standalone Story deferred ({folder}): {reason}", "INFO")
                    continue

        try:
            publish_instagram_package(cfg, folder, post, ig_accounts, with_story=True)
            published += 1
        except Exception as exc:
            log(f"Publish ERROR ({folder}): {exc}", "ERROR")
            tg_notify(cfg, f"🚨 <b>Otopilot Yayın Hatası (LXC)</b>\nPaket: <code>{folder}</code>\nHata: {exc}")

    # 3. Proactive Health Watchdog
    if not force_folder:
        run_health_check(cfg, ig_accounts, folders=folders)
        check_due_reminders(cfg)

    log(f"Dispatch cycle complete. Checked={len(folders)} Published={published}")
    return published


def check_due_reminders(cfg: dict) -> int:
    """Send Telegram @d8el_bot alert for any due, uncompleted manual reminder."""
    if not REMINDERS_FILE.exists():
        return 0
    try:
        items = json.loads(REMINDERS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return 0
    now = dt.datetime.now()
    changed = False
    sent = 0
    for item in items:
        if item.get("done") or item.get("notified") or not item.get("remind_at"):
            continue
        try:
            due = dt.datetime.strptime(item["remind_at"], "%Y-%m-%d %H:%M")
        except Exception:
            continue
        if due <= now:
            copy_block = f"\n\n<code>{item['copy_text']}</code>" if item.get("copy_text") else ""
            tg_notify(
                cfg,
                f"⏰ <b>Sosyal Stüdyo Hatırlatıcısı</b>\n"
                f"📌 <b>{item.get('title', '')}</b>\n"
                f"🕒 Saat: {item['remind_at']} UTC+3{copy_block}",
            )
            item["notified"] = True
            changed = True
            sent += 1
            log(f"Reminder sent to Telegram: {item.get('title')}", "OK")
    if changed:
        REMINDERS_FILE.write_text(json.dumps(items, ensure_ascii=False, indent=2), encoding="utf-8")
    return sent


def main() -> None:
    parser = argparse.ArgumentParser(description="Gölge Proxmox LXC 7/24 Social Autopilot v2")
    parser.add_argument("--dispatch", action="store_true", help="Publish due IG Reels + TG callbacks + Health watchdog")
    parser.add_argument("--publish-now", metavar="FOLDER", help="Publish a specific queue folder immediately")
    parser.add_argument("--analytics", action="store_true", help="Refresh 5-channel (3 IG + 2 YT) analytics + A/B & Radar")
    parser.add_argument("--health", action="store_true", help="Run proactive token & publish health check now")
    parser.add_argument("--weekly-briefing", action="store_true", help="Run Monday 09:30 5-channel Telegram briefing")
    parser.add_argument("--tg-poll", action="store_true", help="Poll Telegram inline keyboard callbacks once")
    args = parser.parse_args()

    cfg = load_config()
    if not cfg.get("NC_URL") or not cfg.get("NC_USER") or not cfg.get("NC_APP_PASS"):
        log("Missing NC_URL / NC_USER / NC_APP_PASS in server/secrets/", "ERROR")
        sys.exit(1)

    if args.publish_now:
        run_dispatch(cfg, force_folder=args.publish_now)
    elif args.analytics:
        refresh_all_analytics(cfg, load_ig_accounts())
    elif args.health:
        run_health_check(cfg, load_ig_accounts())
    elif args.weekly_briefing:
        run_weekly_briefing(cfg, load_ig_accounts())
    elif args.tg_poll:
        poll_telegram_callbacks(cfg, load_ig_accounts())
    else:
        run_dispatch(cfg)


if __name__ == "__main__":
    main()
