#!/usr/bin/env python3
"""
GölgeSiber & Gece Lore & Dalaman Airport Suites — 7/24 Proxmox LXC Social Autopilot
Modern, zero-Windows-dependency engine using Nextcloud WebDAV + OCS API,
Meta Instagram Graph API v27.0, YouTube Data API v3, and Telegram Bot API.
"""

import argparse
import base64
import datetime as dt
import json
import os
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
QUEUE_REMOTE = "_YAYIN_KUYRUGU"
ARCHIVE_REMOTE = "_YAYIN_KUYRUGU/_YAYINLANDI"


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
        "YT_CLIENT_ID", "YT_CLIENT_SECRET",
    ]:
        if os.environ.get(k):
            cfg[k] = os.environ[k]
    return cfg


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
    with urllib.request.urlopen(req, timeout=25) as resp:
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
        with urllib.request.urlopen(req, timeout=20) as resp:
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


def tg_notify(cfg: dict, text: str) -> None:
    tok = cfg.get("TELEGRAM_BOT_TOKEN")
    cid = cfg.get("TELEGRAM_CHAT_ID")
    if not tok or not cid:
        return
    try:
        payload = json.dumps({
            "chat_id": cid,
            "text": text,
            "parse_mode": "HTML",
            "disable_web_page_preview": True,
        }).encode("utf-8")
        req = urllib.request.Request(
            f"https://api.telegram.org/bot{tok}/sendMessage",
            data=payload,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15):
            pass
    except Exception as exc:
        log(f"Telegram notify error: {exc}", "WARN")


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
            by_user[uname] = {"ig_id": ig_id, "token": tok, "username": uname}
    return by_user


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


def publish_instagram_package(cfg: dict, folder: str, post: dict, ig_accounts: dict, with_story: bool = True) -> dict:
    ch = str(post.get("channel", "")).lower().lstrip("@")
    acc = ig_accounts.get(ch)
    if not acc:
        raise RuntimeError(f"IG account token not found for @{ch}")

    files = post.get("files") or {}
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

        log(f"IG REELS container creating for @{ch} ({folder})...")
        c_res = graph_post(f"{acc['ig_id']}/media", params)
        cid = c_res["id"]
        if not wait_container(cid, acc["token"]):
            raise RuntimeError(f"Meta transcode failed for container {cid}")

        pub = graph_post(f"{acc['ig_id']}/media_publish", {"creation_id": cid, "access_token": acc["token"]})
        media_id = pub["id"]
        perma = graph_get(media_id, {"fields": "permalink", "access_token": acc["token"]}).get("permalink", "")

        story_ok = False
        if story_name:
            try:
                sid_s, s_url = ocs_create_temp_share(cfg, f"{QUEUE_REMOTE}/{folder}/{story_name}")
                shares.append(sid_s)
                sc = graph_post(f"{acc['ig_id']}/media", {
                    "media_type": "STORIES",
                    "video_url": s_url,
                    "access_token": acc["token"],
                })
                if wait_container(sc["id"], acc["token"]):
                    graph_post(f"{acc['ig_id']}/media_publish", {"creation_id": sc["id"], "access_token": acc["token"]})
                    story_ok = True
            except Exception as exc:
                log(f"Story publish warning ({folder}): {exc}", "WARN")

        post["status"] = "published"
        post["ig_media_id"] = media_id
        post["ig_permalink"] = perma
        post["published_at_actual"] = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
        webdav_put_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json", post)
        webdav_move(cfg, f"{QUEUE_REMOTE}/{folder}", f"{ARCHIVE_REMOTE}/{folder}")

        tg_notify(
            cfg,
            f"✅ <b>Instagram Reels Otomatik Yayınlandı (Proxmox LXC)!</b>\n"
            f"📸 Hesap: @{ch}\n🎬 Paket: <code>{folder}</code>\n"
            f"🖼️ Kapak: {'Evet' if cover_name else 'Hayır'} | ✨ Story: {'Evet' if story_ok else 'Hayır'}\n"
            f"🔗 {perma}"
        )
        log(f"PUBLISHED OK @{ch} -> {perma}", "OK")
        return {"ok": True, "media_id": media_id, "permalink": perma, "story_ok": story_ok}
    finally:
        for sid in shares:
            ocs_delete_share(cfg, sid)


def refresh_ig_analytics(cfg: dict, ig_accounts: dict) -> dict:
    result = {"updated_at": dt.datetime.now().isoformat(), "instagram": {}}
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
            result["instagram"][uname] = {
                "followers": prof.get("followers_count", 0),
                "media_count": prof.get("media_count", 0),
                "recent": media[:6],
            }
        except Exception as exc:
            log(f"IG analytics warn @{uname}: {exc}", "WARN")
    (DATA_DIR / "social-analytics.json").write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def run_dispatch(cfg: dict, force_folder: str | None = None) -> int:
    ig_accounts = load_ig_accounts()
    folders = webdav_list_dirs(cfg, QUEUE_REMOTE)
    now = dt.datetime.now()
    published = 0

    for folder in folders:
        if force_folder and force_folder != folder:
            continue
        post = webdav_get_json(cfg, f"{QUEUE_REMOTE}/{folder}/post.json")
        if not post:
            continue
        status = post.get("status", "queued")
        if not force_folder and status not in ("queued", "approved"):
            continue
        platform = str(post.get("platform", "")).lower()
        if "instagram" not in platform and "reels" not in platform:
            continue

        if not force_folder:
            try:
                pub_dt = dt.datetime.strptime(post["publish_at"], "%Y-%m-%d %H:%M")
            except Exception:
                continue
            if pub_dt > now:
                continue

        try:
            publish_instagram_package(cfg, folder, post, ig_accounts, with_story=True)
            published += 1
        except Exception as exc:
            log(f"Publish ERROR ({folder}): {exc}", "ERROR")
            tg_notify(cfg, f"🚨 <b>Otopilot Yayın Hatası (LXC)</b>\nPaket: <code>{folder}</code>\nHata: {exc}")

    log(f"Dispatch cycle complete. Checked={len(folders)} Published={published}")
    return published


def main() -> None:
    parser = argparse.ArgumentParser(description="Gölge Proxmox LXC 7/24 Social Autopilot")
    parser.add_argument("--dispatch", action="store_true", help="Publish all due Instagram Reels + Story")
    parser.add_argument("--publish-now", metavar="FOLDER", help="Publish a specific queue folder immediately")
    parser.add_argument("--analytics", action="store_true", help="Refresh 5-channel analytics JSON")
    args = parser.parse_args()

    cfg = load_config()
    if not cfg.get("NC_URL") or not cfg.get("NC_USER") or not cfg.get("NC_APP_PASS"):
        log("Missing NC_URL / NC_USER / NC_APP_PASS in server/secrets/", "ERROR")
        sys.exit(1)

    if args.publish_now:
        run_dispatch(cfg, force_folder=args.publish_now)
    elif args.analytics:
        refresh_ig_analytics(cfg, load_ig_accounts())
    else:
        run_dispatch(cfg)


if __name__ == "__main__":
    main()
