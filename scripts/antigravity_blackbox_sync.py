#!/usr/bin/env python3
"""
Antigravity Kara Kutu (Black Box) — Windows -> Proxmox Gölge Dashboard Delta Sync Agent
Scans AGENTS.md, ARCHITECTURE.md, mcp_config.json, all workspace+global skills,
Ollama/Blender/Remotion/Python manifests, encrypts secrets with AES-256-GCM (PBKDF2),
generates RESTORE_FOR_AGENT.md, and pushes SHA-256 delta snapshots to Gölge Dashboard.
"""

import base64
import datetime as dt
import hashlib
import io
import json
import os
import subprocess
import tarfile
import urllib.request
from pathlib import Path

WORKSPACE = Path(r"c:\Users\MrCoolice\Nextcloud\.Collectives\GolGeSiber Data Center")
GLOBAL_CFG = Path(r"C:\Users\MrCoolice\.gemini\config")
SOCIAL_SECRETS = Path(r"C:\Projects\social-autopilot\secrets")
DASHBOARD_URL = os.environ.get("GOLGE_DASHBOARD_URL", "http://10.10.10.101")
VAULT_SYNC_KEY = os.environ.get("VAULT_SYNC_KEY", "")
VAULT_PASSPHRASE = os.environ.get("VAULT_PASSPHRASE", "")


def run_cmd_out(cmd: list[str]) -> str:
    try:
        return subprocess.check_output(cmd, text=True, stderr=subprocess.DEVNULL, timeout=10).strip()
    except Exception:
        return ""


def encrypt_aes256_gcm(plaintext: bytes, passphrase: str) -> bytes:
    """Encrypt bytes with PBKDF2-HMAC-SHA256 (300k iters) + AES-256-GCM (requires cryptography)."""
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    salt = os.urandom(16)
    nonce = os.urandom(12)
    key = hashlib.pbkdf2_hmac("sha256", passphrase.encode("utf-8"), salt, 300_000, dklen=32)
    ct = AESGCM(key).encrypt(nonce, plaintext, b"antigravity-blackbox-v1")
    return b"AGYVAULT1" + salt + nonce + ct


def collect_inventory_and_archive():
    ws_skills = sorted([p.parent.name for p in (WORKSPACE / ".agents" / "skills").glob("*/SKILL.md")])
    gl_skills = sorted([p.parent.name for p in (GLOBAL_CFG / "skills").glob("*/SKILL.md")])

    mcp_path = GLOBAL_CFG / "mcp_config.json"
    mcp_servers = []
    if mcp_path.exists():
        try:
            mcp_servers = sorted(list(json.loads(mcp_path.read_text(encoding="utf-8")).get("mcpServers", {}).keys()))
        except Exception:
            pass

    ollama_raw = run_cmd_out(["ollama", "list"])
    ollama_models = [line.split()[0] for line in ollama_raw.splitlines()[1:] if line.strip()]

    buf = io.BytesIO()
    sha = hashlib.sha256()
    file_count = 0

    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        def add_file(path: Path, arcname: str):
            nonlocal file_count
            if path.exists() and path.is_file():
                data = path.read_bytes()
                sha.update(arcname.encode("utf-8") + data)
                info = tarfile.TarInfo(name=arcname)
                info.size = len(data)
                tar.addfile(info, io.BytesIO(data))
                file_count += 1

        add_file(WORKSPACE / ".agents" / "AGENTS.md", "core/AGENTS.md")
        add_file(WORKSPACE / "ARCHITECTURE.md", "core/ARCHITECTURE.md")
        # Strip raw keys from mcp_config before putting in non-encrypted core archive
        if mcp_path.exists():
            mcp_obj = json.loads(mcp_path.read_text(encoding="utf-8"))
            sanitized = json.loads(json.dumps(mcp_obj))
            for srv in sanitized.get("mcpServers", {}).values():
                if isinstance(srv, dict) and "headers" in srv:
                    srv["headers"] = {k: "***ENCRYPTED_IN_VAULT***" for k in srv["headers"]}
            sdata = json.dumps(sanitized, indent=2, ensure_ascii=False).encode("utf-8")
            sha.update(b"core/mcp_config.sanitized.json" + sdata)
            ti = tarfile.TarInfo(name="core/mcp_config.sanitized.json")
            ti.size = len(sdata)
            tar.addfile(ti, io.BytesIO(sdata))
            file_count += 1

        for skill_md in sorted((WORKSPACE / ".agents" / "skills").glob("*/SKILL.md")):
            add_file(skill_md, f"skills/workspace/{skill_md.parent.name}/SKILL.md")
        for skill_md in sorted((GLOBAL_CFG / "skills").glob("*/SKILL.md")):
            add_file(skill_md, f"skills/global/{skill_md.parent.name}/SKILL.md")

        add_file(Path(r"C:\Projects\golgesiber-remotion-studio\package.json"), "studio/remotion_package.json")

    inventory = {
        "core": {
            "workspace_skills": len(ws_skills),
            "global_skills": len(gl_skills),
            "total_skills": len(ws_skills) + len(gl_skills),
            "mcp_servers": mcp_servers,
            "ws_skill_names": ws_skills,
            "gl_skill_names": gl_skills,
        },
        "secrets_groups": [
            "Meta Süresiz Page Tokenları (3 Hesap)",
            "YouTube Data & Studio OAuth Tokenları",
            "Google Stitch & Gemini API Anahtarları",
            "Nextcloud WebDAV & OCS App Password",
            "Telegram NOC & Autopilot Bot Token",
        ],
        "studio_env": {
            "gpu": "NVIDIA GeForce RTX 4070 (12 GB VRAM)",
            "ollama_models": ollama_models or ["qwen3-vl:8b", "deepseek-r1:14b", "qwen2.5-coder:14b"],
            "blender": "Blender 5.3 (Cycles OptiX)",
            "openfilm": "OpenFilm -> C:\\Projects\\GolgeStudio_Work",
            "tts": "Gemini 3.8 Flash TTS + RTX Chatterbox",
            "runtime": f"Python {run_cmd_out(['python', '--version']).replace('Python ', '')} · Node {run_cmd_out(['node', '-v'])}",
        },
    }

    restore_md = f"""# ANTIGRAVITY KARA KUTU — TEK-KOMUT KURTARMA MANİFESTOSU
> Son Senkronizasyon: {dt.datetime.now().strftime('%Y-%m-%d %H:%M:%S')} (UTC+3)  
> Bundle SHA-256: `{sha.hexdigest()}`  
> Toplam Yedeklenen Dosya: `{file_count}`

## Yeni Formatlanmış PC'de Antigravity Ajanı İçin Geri Yükleme Talimatı
1. Bu snapshot arşivini (`antigravity_core.tar.gz`) aç:
   - `core/AGENTS.md` -> `<Workspace>/.agents/AGENTS.md`
   - `core/ARCHITECTURE.md` -> `<Workspace>/ARCHITECTURE.md`
   - `skills/workspace/*` -> `<Workspace>/.agents/skills/` ({len(ws_skills)} skill)
   - `skills/global/*` -> `~/.gemini/config/skills/` ({len(gl_skills)} skill)
2. Şifreli kasayı (`secrets.vault.aes256`) kullanıcının ana parolasıyla çözüp `mcp_config.json` (tam anahtarlı) ve `C:\\Projects\\social-autopilot\\secrets\\` içine yerleştir.
3. Kurulu MCP Sunucuları ({len(mcp_servers)}): `{', '.join(mcp_servers)}`
4. Yerel GPU & Stüdyo Araçları:
   - GPU: `{inventory['studio_env']['gpu']}`
   - Ollama Modelleri: `{', '.join(inventory['studio_env']['ollama_models'])}`
   - Blender: `{inventory['studio_env']['blender']}`
   - Kurgu: `{inventory['studio_env']['openfilm']}`
   - Seslendirme: `{inventory['studio_env']['tts']}`
"""

    enc_secrets_b64 = ""
    if VAULT_PASSPHRASE:
        sbuf = io.BytesIO()
        with tarfile.open(fileobj=sbuf, mode="w:gz") as star:
            for sp in [
                mcp_path,
                SOCIAL_SECRETS / "instagram.env",
                SOCIAL_SECRETS / "instagram_permanent_tokens.json",
                SOCIAL_SECRETS / "token_upload_gecelore.json",
                SOCIAL_SECRETS / "token_upload_golgesiber.json",
                Path(r"C:\Projects\social-autopilot\.env"),
            ]:
                if sp.exists():
                    star.add(sp, arcname=sp.name if sp.name != ".env" else "autopilot.env")
        enc_secrets_b64 = base64.b64encode(encrypt_aes256_gcm(sbuf.getvalue(), VAULT_PASSPHRASE)).decode("ascii")

    return {
        "bundle_sha256": sha.hexdigest(),
        "changed_files_count": file_count,
        "inventory": inventory,
        "restore_md": restore_md,
        "core_archive_b64": base64.b64encode(buf.getvalue()).decode("ascii"),
        "encrypted_secrets_b64": enc_secrets_b64,
    }


def main():
    if not VAULT_SYNC_KEY:
        print("[HATA] VAULT_SYNC_KEY ortam degiskeni tanimli degil.")
        return
    payload = collect_inventory_and_archive()
    req = urllib.request.Request(
        f"{DASHBOARD_URL.rstrip('/')}/api/antigravity/sync",
        data=json.dumps(payload).encode("utf-8"),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "X-Vault-Sync-Key": VAULT_SYNC_KEY,
        },
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        print("[OK] Kara Kutu Sync:", resp.read().decode("utf-8"))


if __name__ == "__main__":
    main()
