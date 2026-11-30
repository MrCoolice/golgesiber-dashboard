#!/usr/bin/env python3
"""
GölgeSiber Veri Merkezi — Zero-Trust Live Audit Telemetry Collector
Proxmox VE host (pvenew) üzerinde çalışır, hiçbir API token/şifre paylaşmadan
canlı JSON raporunu CT 108 (golgesiber-dashboard) içine pct push ile gönderir.
"""
import json
import os
import re
import subprocess
import sys
from datetime import datetime, timezone

CACHE_FILE = "/tmp/live-audit.json"
TARGET_CT = "108"
TARGET_PATH = "/root/golgesiber-dashboard/server/data/live-audit.json"
REFRESH_APT = "--refresh-apt" in sys.argv


def run(cmd, timeout=20):
    try:
        r = subprocess.run(cmd, shell=True, capture_output=True, text=True, timeout=timeout)
        return r.returncode, r.stdout.strip(), r.stderr.strip()
    except Exception as e:
        return 1, "", str(e)


prev = {}
if os.path.exists(CACHE_FILE):
    try:
        with open(CACHE_FILE, "r", encoding="utf-8") as f:
            prev = json.load(f)
    except Exception:
        prev = {}

# 1. Host Bilgisi
_, kernel, _ = run("uname -r")
_, pvever, _ = run("pveversion")
_, uptime_str, _ = run("uptime -p")
_, load_raw, _ = run("cat /proc/loadavg")
_, mem_raw, _ = run("free -m | awk '/Mem:/ {print $2, $3}'")
mem_total, mem_used = (int(x) for x in mem_raw.split()[:2]) if mem_raw else (0, 0)

if REFRESH_APT:
    run("apt-get update -qq", timeout=45)
_, host_upd_out, _ = run("apt list --upgradable 2>/dev/null | grep -c '\\[upgradable' || true")
host_updates = int(host_upd_out) if host_upd_out.isdigit() else 0

# 2. OPNsense Bilgisi
rc, opn_ver, _ = run("ssh -o ConnectTimeout=3 -o BatchMode=yes root@192.168.1.5 'opnsense-version' 2>/dev/null", timeout=8)
opn_version = opn_ver if rc == 0 and opn_ver else prev.get("opnsense", {}).get("version", "Bilinmiyor")
opn_update_avail = prev.get("opnsense", {}).get("update_available", False)
if REFRESH_APT and rc == 0:
    rc_u, _, _ = run("ssh -o ConnectTimeout=3 -o BatchMode=yes root@192.168.1.5 'opnsense-update -c' 2>/dev/null", timeout=15)
    opn_update_avail = (rc_u == 0)

# 3. VM & LXC Envanteri
guests = []
live_ids = set()

_, qm_out, _ = run("qm list")
for line in qm_out.splitlines()[1:]:
    p = line.split()
    if len(p) < 5:
        continue
    vmid, name, status = p[0], p[1], p[2]
    live_ids.add(vmid)
    _, cfg, _ = run(f"qm config {vmid}")
    cores = re.search(r"^cores:\s*(\d+)", cfg, re.M)
    mem = re.search(r"^memory:\s*(\d+)", cfg, re.M)
    onboot = re.search(r"^onboot:\s*(\d+)", cfg, re.M)
    disk = re.search(r"^(?:scsi0|virtio0):\s*([^:,]+):.*size=([^,\s]+)", cfg, re.M)
    net = re.search(r"^net0:\s*(.+)$", cfg, re.M)
    vlan = "LAN/Trunk"
    if net:
        t = re.search(r"tag=(\d+)", net.group(1))
        if t:
            vlan = f"VLAN {t.group(1)}"
    ip_map = {"101": "192.168.1.5 (GW)", "102": "10.10.10.102", "112": "192.168.1.x"}
    guests.append({
        "id": int(vmid), "type": "VM", "name": name, "status": status,
        "vlan": vlan, "ip": ip_map.get(vmid, "-"), "dns": "-",
        "cores": int(cores.group(1)) if cores else 0,
        "memory_mb": int(mem.group(1)) if mem else 0,
        "disk": disk.group(2) if disk else "-",
        "storage": disk.group(1) if disk else "-",
        "onboot": onboot.group(1) == "1" if onboot else False,
        "updates": 0, "warnings": []
    })

_, pct_out, _ = run("pct list")
for line in pct_out.splitlines()[1:]:
    p = line.split()
    if len(p) < 3:
        continue
    ctid, status, name = p[0], p[1], p[-1]
    live_ids.add(ctid)
    _, cfg, _ = run(f"pct config {ctid}")
    cores = re.search(r"^cores:\s*(\d+)", cfg, re.M)
    mem = re.search(r"^memory:\s*(\d+)", cfg, re.M)
    onboot = re.search(r"^onboot:\s*(\d+)", cfg, re.M)
    ns = re.search(r"^nameserver:\s*(\S+)", cfg, re.M)
    disk = re.search(r"^rootfs:\s*([^:,]+):.*size=([^,\s]+)", cfg, re.M)
    net = re.search(r"^net0:\s*(.+)$", cfg, re.M)
    ip_str, vlan = "-", "-"
    if net:
        ipm = re.search(r"ip=([^,/]+)", net.group(1))
        tagm = re.search(r"tag=(\d+)", net.group(1))
        if ipm:
            ip_str = ipm.group(1)
        if tagm:
            vlan = f"VLAN {tagm.group(1)}"
    dns_val = ns.group(1) if ns else "-"
    warnings = []
    if vlan == "VLAN 30" and dns_val != "10.40.40.109":
        warnings.append("CLOUD_VLAN DNS 10.40.40.109 olmali")
    upd_cnt = 0
    if status == "running":
        if REFRESH_APT:
            run(f"pct exec {ctid} -- apt-get update -qq", timeout=35)
        _, uo, _ = run(
            f"pct exec {ctid} -- bash -c \"apt list --upgradable 2>/dev/null | grep -c '\\[upgradable' || true\"",
            timeout=10
        )
        upd_cnt = int(uo) if uo.isdigit() else 0
    guests.append({
        "id": int(ctid), "type": "LXC", "name": name, "status": status,
        "vlan": vlan, "ip": ip_str, "dns": dns_val,
        "cores": int(cores.group(1)) if cores else 0,
        "memory_mb": int(mem.group(1)) if mem else 0,
        "disk": disk.group(2) if disk else "-",
        "storage": disk.group(1) if disk else "-",
        "onboot": onboot.group(1) == "1" if onboot else False,
        "updates": upd_cnt, "warnings": warnings
    })

guests.sort(key=lambda x: x["id"])

# 4. Depolama & ZFS
_, zfs_health, _ = run("zpool status -x")
storages = []
_, sm_out, _ = run("pvesm status")
for line in sm_out.splitlines()[1:]:
    p = line.split()
    if len(p) < 7 or p[2] == "disabled":
        continue
    total_gb = round(int(p[3]) / 1048576, 1) if p[3].isdigit() else 0
    used_gb = round(int(p[4]) / 1048576, 1) if p[4].isdigit() else 0
    pct = float(p[6].replace("%", "")) if "%" in p[6] else 0.0
    storages.append({
        "name": p[0], "type": p[1], "status": p[2],
        "total_gb": total_gb, "used_gb": used_gb, "used_pct": pct
    })

# 5. Yedekleme & Ölü Yedek Dedektörü
pbs_running = any(g["id"] == 102 and g["status"] == "running" for g in guests)
pbs_summary = prev.get("backups", {}).get("pbs_groups", [])
dead_backups = prev.get("backups", {}).get("dead_backups", [])

if pbs_running:
    rc_p, pbs_out, _ = run("pvesm list PBS --content backup", timeout=25)
    if rc_p == 0 and pbs_out:
        counts, sizes = {}, {}
        for line in pbs_out.splitlines()[1:]:
            p = line.split()
            if len(p) >= 5:
                vid = p[4]
                counts[vid] = counts.get(vid, 0) + 1
                sizes[vid] = sizes.get(vid, 0) + (int(p[3]) if p[3].isdigit() else 0)
        pbs_summary = []
        dead_backups = []
        for vid in sorted(counts.keys(), key=lambda x: int(x) if x.isdigit() else 9999):
            item = {
                "vmid": vid,
                "count": counts[vid],
                "raw_gb": round(sizes[vid] / 1073741824, 1),
                "is_live": vid in live_ids
            }
            pbs_summary.append(item)
            if vid not in live_ids:
                dead_backups.append({"storage": "PBS", **item})

acil_list = []
_, acil_out, _ = run("pvesm list Acil_Kurtarma_120G --content backup", timeout=15)
for line in acil_out.splitlines()[1:]:
    p = line.split()
    if len(p) >= 5:
        acil_list.append({
            "vmid": p[4],
            "size_gb": round(int(p[3]) / 1073741824, 2),
            "volid": p[0].split("/")[-1]
        })

data = {
    "generated_at": datetime.now(timezone.utc).astimezone().isoformat(timespec="seconds"),
    "host": {
        "hostname": "pvenew",
        "pve_version": pvever,
        "kernel": kernel,
        "uptime": uptime_str,
        "load": load_raw.split()[:3] if load_raw else [],
        "mem_total_mb": mem_total,
        "mem_used_mb": mem_used,
        "pending_updates": host_updates,
        "zfs_health": zfs_health or "unknown"
    },
    "opnsense": {
        "version": opn_version,
        "update_available": opn_update_avail
    },
    "guests": guests,
    "storages": storages,
    "backups": {
        "pbs_online": pbs_running,
        "pbs_groups": pbs_summary,
        "acil_kurtarma": acil_list,
        "dead_backups": dead_backups
    },
    "schedules": [
        {"name": "PBS Akilli Uyku", "time": "20:00 - 09:55 (00:35-01:15 / Paz 02:45 acik)"},
        {"name": "OnlyOffice (CT 100) Uyku", "time": "00:00 - 08:30"},
        {"name": "Nextcloud (CT 117) Uyku", "time": "01:30 - 09:45"},
        {"name": "Gunluk PBS (101, 117)", "time": "Her gun 00:40"},
        {"name": "PVE Hibrit Host Yedek", "time": "Her gun 01:05"},
        {"name": "Web/Dev PBS (6 CT)", "time": "Pzt-Cmt 10/13/16/19:00"},
        {"name": "Pazar Altyapi & Offline DR", "time": "Paz 01:00 (PBS) & 02:30 (Acil_Kurtarma)"}
    ]
}

with open(CACHE_FILE, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)

run(f"pct push {TARGET_CT} {CACHE_FILE} {TARGET_PATH}", timeout=15)
print(f"OK: {len(guests)} guest, {len(storages)} storage, {len(dead_backups)} dead backup -> CT {TARGET_CT}")
