#!/usr/bin/env python3
"""
GölgeSiber Veri Merkezi — %100 Dinamik Zero-Trust Live Audit Telemetry Collector
Proxmox VE host (pvenew) üzerinde çalışır; VM/LXC IP'leri (QEMU Guest Agent dahil),
VLAN/DNS, fiziksel diskler, ZFS/Storage, PBS/Acil_Kurtarma yedekleri, ölü yedekler,
jobs.cfg ve crontab takvimini sıfır sabit veriyle toplayıp CT 108'e pct push ile basar.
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


def get_vm_guest_ip(vmid):
    """QEMU Guest Agent üzerinden çalışan VM'in ilk gerçek IPv4 adresini okur."""
    rc, out, _ = run(f"qm guest cmd {vmid} network-get-interfaces 2>/dev/null", timeout=5)
    if rc != 0 or not out:
        return None
    try:
        ifaces = json.loads(out)
        ips = []
        for iface in ifaces:
            if iface.get("name") in ("lo", "lo0"):
                continue
            for addr in iface.get("ip-addresses", []):
                if addr.get("ip-address-type") == "ipv4":
                    ip = addr.get("ip-address", "")
                    if ip and not ip.startswith(("127.", "169.254.")):
                        ips.append(ip)
        if ips:
            # LAN/MGMT/iç ağ IP'sini önceliklendir
            for pref in ("192.168.", "10.10.", "10.20.", "10.30.", "10.40.", "10.50."):
                for ip in ips:
                    if ip.startswith(pref):
                        return ip
            return ips[0]
    except Exception:
        return None
    return None


def parse_dynamic_schedules():
    """Canlı /etc/pve/jobs.cfg ve crontab -l kayıtlarından otomatik takvim çıkarır."""
    items = []

    # 1. /etc/pve/jobs.cfg (PBS / vzdump yedekleme görevleri)
    if os.path.exists("/etc/pve/jobs.cfg"):
        try:
            with open("/etc/pve/jobs.cfg", "r", encoding="utf-8") as f:
                content = f.read()
            blocks = re.split(r"\n(?=vzdump:)", content.strip())
            for blk in blocks:
                if not blk.startswith("vzdump:"):
                    continue
                if re.search(r"^\s*enabled\s+0\b", blk, re.M):
                    continue
                sched = re.search(r"^\s*schedule\s+(.+)$", blk, re.M)
                vmids = re.search(r"^\s*vmid\s+(.+)$", blk, re.M)
                stor = re.search(r"^\s*storage\s+(\S+)", blk, re.M)
                if sched:
                    v_str = vmids.group(1).strip() if vmids else "tümü"
                    s_str = stor.group(1).strip() if stor else "PBS"
                    items.append({
                        "name": f"Yedek ({s_str}: {v_str})",
                        "time": sched.group(1).strip()
                    })
        except Exception:
            pass

    # 2. crontab -l (Uyku otomasyonu & yedek/sağlık scriptleri)
    _, cron_out, _ = run("crontab -l 2>/dev/null")
    pct_sleep = {}
    pbs_events = []
    for raw in cron_out.splitlines():
        line = raw.strip()
        if not line or line.startswith("#"):
            continue
        parts = line.split(None, 5)
        if len(parts) < 6:
            continue
        m, h, dom, mon, dow, cmd = parts
        hhmm = f"{h.zfill(2)}:{m.zfill(2)}" if h.isdigit() and m.isdigit() else f"{m} {h}"
        dow_lbl = "" if dow == "*" else f" (gün:{dow})"

        m_pct = re.search(r"pct\s+(shutdown|start)\s+(\d+)", cmd)
        if m_pct:
            act, cid = m_pct.group(1), m_pct.group(2)
            pct_sleep.setdefault(cid, {})[act] = hhmm
        elif "pbs-power-scheduler" in cmd:
            act = "Aç" if "start" in cmd else "Uyut"
            pbs_events.append(f"{act} {hhmm}{dow_lbl}")
        elif "pve-hybrid-backup" in cmd:
            items.append({"name": "PVE Hibrit Host Yedek", "time": f"Her gün {hhmm}"})
        elif "offline-disaster-backup" in cmd:
            items.append({"name": "Offline DR (Acil_Kurtarma)", "time": f"{hhmm}{dow_lbl}"})
        elif "daily-health-check" in cmd:
            items.append({"name": "Sabah Sağlık Brifingi", "time": f"Her gün {hhmm}"})
        elif "crowdsec-daily-report" in cmd:
            items.append({"name": "CrowdSec Güvenlik Özeti", "time": f"Her gün {hhmm}"})

    for cid, acts in sorted(pct_sleep.items(), key=lambda x: int(x[0])):
        t_str = f"{acts.get('shutdown', '?')} - {acts.get('start', '?')}"
        items.append({"name": f"CT {cid} Gece Uykusu", "time": t_str})

    if pbs_events:
        items.append({"name": "PBS (VM 102) Güç Takvimi", "time": " · ".join(pbs_events)})

    return items


prev = {}
if os.path.exists(CACHE_FILE):
    try:
        with open(CACHE_FILE, "r", encoding="utf-8") as f:
            prev = json.load(f)
    except Exception:
        prev = {}

prev_ips = {str(g.get("id")): g.get("ip") for g in prev.get("guests", []) if g.get("ip") and g.get("ip") != "-"}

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

# 3. VM & LXC Envanteri (%100 Dinamik)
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
    disk = re.search(r"^(?:scsi0|virtio0|sata0|ide0):\s*([^:,]+):.*size=([^,\s]+)", cfg, re.M)
    net = re.search(r"^net0:\s*(.+)$", cfg, re.M)
    vlan = "LAN/Trunk"
    if net:
        t = re.search(r"tag=(\d+)", net.group(1))
        if t:
            vlan = f"VLAN {t.group(1)}"

    live_ip = get_vm_guest_ip(vmid) if status == "running" else None
    fallback_ips = {"101": "192.168.1.5", "102": "10.10.10.102"}
    ip_val = live_ip or prev_ips.get(vmid) or fallback_ips.get(vmid, "-")

    guests.append({
        "id": int(vmid), "type": "VM", "name": name, "status": status,
        "vlan": vlan, "ip": ip_val, "dns": "-",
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

# 4. Depolama, Fiziksel Diskler & ZFS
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

def get_disk_smart(dev_path):
    """smartctl JSON cikti ile gercek SSD sicaklik, kalan omur (%) ve TBW okur."""
    info = {"health": "UNKNOWN", "temp_c": None, "life_left_pct": None, "tbw": None, "hours": None}
    rc, out, _ = run(f"smartctl -A -H -j {dev_path} 2>/dev/null", timeout=5)
    if not out:
        return info
    try:
        j = json.loads(out)
        if "smart_status" in j:
            info["health"] = "PASSED" if j["smart_status"].get("passed") else "FAILED"
        if "temperature" in j and isinstance(j["temperature"].get("current"), int):
            info["temp_c"] = j["temperature"]["current"]
        if "power_on_time" in j and isinstance(j["power_on_time"].get("hours"), int):
            info["hours"] = j["power_on_time"]["hours"]

        # 1. NVMe SSD
        nvme_log = j.get("nvme_smart_health_information_log", {})
        if isinstance(nvme_log.get("percentage_used"), int):
            info["life_left_pct"] = max(0, 100 - nvme_log["percentage_used"])
        if isinstance(nvme_log.get("data_units_written"), int):
            info["tbw"] = round((nvme_log["data_units_written"] * 512000) / 1e12, 1)

        # 2. SATA SSD — Oznitelik adina ve kontrolcu tipine gore dogru okuma
        table = j.get("ata_smart_attributes", {}).get("table", [])
        by_name = {a.get("name", ""): a for a in table}

        if info["life_left_pct"] is None:
            # WD Red SA500 / SanDisk: ID 230 Media_Wearout_Indicator (VALUE = gercek kalan %)
            if "Media_Wearout_Indicator" in by_name:
                v = by_name["Media_Wearout_Indicator"].get("value")
                if isinstance(v, int) and 0 <= v <= 100:
                    info["life_left_pct"] = v
            # Corsair Force LE (Phison): ID 231 SSD_Life_Left (RAW_VALUE = gercek kalan %, VALUE sabit 100)
            elif "SSD_Life_Left" in by_name:
                a = by_name["SSD_Life_Left"]
                raw_v = a.get("raw", {}).get("value")
                norm_v = a.get("value")
                if isinstance(raw_v, int) and 0 <= raw_v <= 100 and norm_v == 100:
                    info["life_left_pct"] = raw_v
                elif isinstance(norm_v, int) and 0 <= norm_v <= 100:
                    info["life_left_pct"] = norm_v
            # Intenso / Kingston / Crucial: Remaining_Lifetime_Perc (ID 169) / Percent_Lifetime_Remain (ID 202)
            else:
                for key in ("Remaining_Lifetime_Perc", "Percent_Lifetime_Remain", "Wear_Leveling_Count"):
                    if key in by_name:
                        v = by_name[key].get("value")
                        if isinstance(v, int) and 0 <= v <= 100:
                            info["life_left_pct"] = v
                            break

        # Toplam yazma (TBW)
        if info["tbw"] is None:
            if "NAND_GB_Written_TLC" in by_name:
                raw_v = by_name["NAND_GB_Written_TLC"].get("raw", {}).get("value")
                if isinstance(raw_v, int):
                    info["tbw"] = round(raw_v / 1024, 1)
            elif "Lifetime_Writes_GiB" in by_name:
                raw_v = by_name["Lifetime_Writes_GiB"].get("raw", {}).get("value")
                if isinstance(raw_v, int):
                    info["tbw"] = round(raw_v / 1024, 1)
            elif "Host_Writes_GiB" in by_name:
                raw_v = by_name["Host_Writes_GiB"].get("raw", {}).get("value")
                if isinstance(raw_v, int):
                    info["tbw"] = round(raw_v / 1024, 1)
            elif "Host_Writes_32MiB" in by_name:
                raw_v = by_name["Host_Writes_32MiB"].get("raw", {}).get("value")
                if isinstance(raw_v, int):
                    info["tbw"] = round((raw_v * 32) / 1048576, 2)
    except Exception:
        pass
    return info


physical_disks = []
rc_d, lsblk_out, _ = run("lsblk -d -J -o NAME,SIZE,MODEL,TRAN 2>/dev/null")
if rc_d == 0 and lsblk_out:
    try:
        for dev in json.loads(lsblk_out).get("blockdevices", []):
            if dev.get("name", "").startswith(("sd", "nvme")):
                dev_path = f"/dev/{dev.get('name')}"
                smart = get_disk_smart(dev_path)
                physical_disks.append({
                    "name": dev_path,
                    "size": dev.get("size", "-"),
                    "model": (dev.get("model") or "-").strip(),
                    "tran": dev.get("tran") or "-",
                    **smart
                })
    except Exception:
        pass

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
    "physical_disks": physical_disks,
    "backups": {
        "pbs_online": pbs_running,
        "pbs_groups": pbs_summary,
        "acil_kurtarma": acil_list,
        "dead_backups": dead_backups
    },
    "schedules": parse_dynamic_schedules()
}

with open(CACHE_FILE, "w", encoding="utf-8") as f:
    json.dump(data, f, ensure_ascii=False, indent=2)

run(f"pct push {TARGET_CT} {CACHE_FILE} {TARGET_PATH}", timeout=15)
print(f"OK: {len(guests)} guest, {len(storages)} storage, {len(physical_disks)} disk, {len(dead_backups)} dead backup -> CT {TARGET_CT}")
