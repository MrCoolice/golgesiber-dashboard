#!/usr/bin/env python3
"""
GölgeSiber Kariyer & İş Radarı — Global + DACH + Türkiye İlan Tarayıcı
Ücretsiz kaynaklardan (Arbeitnow, Remotive, RemoteOK, WeWorkRemotely,
opsiyonel python-jobspy ile LinkedIn/Indeed TR & DACH) ilan çeker,
Ulaş Özbek'in EN/TR CV profiline göre 1-5 arası puanlar ve
server/data/career_radar.json dosyasına mevcut başvuru durumlarını koruyarak yazar.
"""

import hashlib
import json
import os
import re
import sys
import urllib.request
import urllib.parse
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DATA_FILE = ROOT_DIR / "server" / "data" / "career_radar.json"

# Ulaş Özbek CV Profili — Çekirdek Yetkinlik Ağırlıkları
HIGH_KEYWORDS = [
    "opnsense", "fortigate", "fortinet", "proxmox", "network security",
    "security architect", "infrastructure architect", "it operations",
    "ops team lead", "it leader", "it manager", "zero trust", "cloudflare",
    "nis2", "nis 2", "suricata", "firewall", "ağ güvenliği", "altyapı mimarı",
    "bt yöneticisi", "siber güvenlik"
]

MED_KEYWORDS = [
    "entra id", "azure ad", "active directory", "m365", "microsoft 365",
    "unifi", "ubiquiti", "vlan", "zfs", "vmware", "esxi", "wazuh", "graylog",
    "siem", "sophos", "vyos", "3cx", "wireguard", "linux", "sysadmin",
    "system administrator", "network administrator", "network engineer",
    "infrastructure engineer", "cloud security", "soc", "noc", "devsecops",
    "sistem yöneticisi", "ağ yöneticisi", "bilgi güvenliği", "sistem mühendisi"
]

DACH_HINTS = [
    "austria", "österreich", "vienna", "wien", "innsbruck", "tirol", "graz",
    "germany", "deutschland", "munich", "berlin", "switzerland", "schweiz",
    "zurich", "zürich", "dach"
]

TR_HINTS = [
    "turkey", "türkiye", "turkiye", "istanbul", "ankara", "izmir", "antalya",
    "muğla", "mugla", "bursa", "kocaeli"
]

HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) GolgeSiber-CareerRadar/1.0"
}


def make_id(source: str, url: str, title: str) -> str:
    raw = f"{source}|{url}|{title}".encode("utf-8", errors="ignore")
    return hashlib.sha256(raw).hexdigest()[:14]


def strip_html(text: str) -> str:
    if not text:
        return ""
    clean = re.sub(r"<[^>]+>", " ", text)
    clean = re.sub(r"\s+", " ", clean).strip()
    return clean[:500]


def detect_region(location: str, title: str, desc: str, default_region: str = "global") -> str:
    blob = f"{location} {title} {desc}".lower()
    if any(k in blob for k in TR_HINTS):
        return "turkey"
    if any(k in blob for k in DACH_HINTS):
        return "dach"
    return default_region


def score_job(title: str, desc: str, location: str, tags: list) -> tuple[float, list[str]]:
    blob = f"{title} {desc} {' '.join(tags)}".lower()
    matched = []
    pts = 0.0

    for kw in HIGH_KEYWORDS:
        if kw in blob:
            pts += 1.4
            matched.append(kw)

    for kw in MED_KEYWORDS:
        if kw in blob:
            pts += 0.65
            matched.append(kw)

    title_l = title.lower()
    if any(t in title_l for t in [
        "network", "security", "infrastructure", "architect", "operations",
        "sysadmin", "system", "firewall", "it lead", "it manager", "cloud",
        "ağ", "güvenlik", "altyapı", "sistem"
    ]):
        pts += 1.0

    loc_l = f"{location} {title}".lower()
    if "remote" in loc_l or "uzaktan" in loc_l or "hibrit" in loc_l or "hybrid" in loc_l:
        pts += 0.3

    score = min(5.0, max(1.0, round(1.0 + pts * 0.55, 1)))
    unique_matched = list(dict.fromkeys(matched))[:8]
    return score, unique_matched


def fetch_json(url: str, timeout: int = 12):
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="ignore"))


def fetch_text(url: str, timeout: int = 12) -> str:
    req = urllib.request.Request(url, headers=HEADERS)
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8", errors="ignore")


def scan_arbeitnow() -> list[dict]:
    jobs = []
    try:
        data = fetch_json("https://www.arbeitnow.com/api/job-board-api")
        for item in data.get("data", [])[:80]:
            title = item.get("title", "").strip()
            company = item.get("company_name", "").strip()
            location = item.get("location", "Europe / DACH")
            remote = bool(item.get("remote"))
            tags = item.get("tags", []) or []
            desc = strip_html(item.get("description", ""))
            url = item.get("url", "")
            if not title or not url:
                continue
            score, matched = score_job(title, desc, location, tags)
            if score < 2.2:
                continue
            region = detect_region(location, title, desc, "dach")
            jobs.append({
                "id": make_id("arbeitnow", url, title),
                "title": title,
                "company": company or "Unknown",
                "location": f"{location} (Remote)" if remote and "remote" not in location.lower() else location,
                "region": region,
                "source": "Arbeitnow (DACH/EU)",
                "url": url,
                "score": score,
                "matched_skills": matched,
                "summary": desc[:260],
                "posted_at": datetime.now(timezone.utc).isoformat(),
            })
    except Exception as e:
        print(f"[warn] arbeitnow: {e}", file=sys.stderr)
    return jobs


def scan_remotive() -> list[dict]:
    jobs = []
    categories = ["devops", "all-others"]
    for cat in categories:
        try:
            url = f"https://remotive.com/api/remote-jobs?category={cat}&limit=40"
            data = fetch_json(url)
            for item in data.get("jobs", []):
                title = item.get("title", "").strip()
                company = item.get("company_name", "").strip()
                location = item.get("candidate_required_location", "Worldwide Remote")
                tags = item.get("tags", []) or []
                desc = strip_html(item.get("description", ""))
                job_url = item.get("url", "")
                if not title or not job_url:
                    continue
                score, matched = score_job(title, desc, location, tags)
                if score < 2.2:
                    continue
                region = detect_region(location, title, desc, "global")
                jobs.append({
                    "id": make_id("remotive", job_url, title),
                    "title": title,
                    "company": company or "Unknown",
                    "location": location or "Remote",
                    "region": region,
                    "source": "Remotive",
                    "url": job_url,
                    "score": score,
                    "matched_skills": matched,
                    "summary": desc[:260],
                    "posted_at": item.get("publication_date") or datetime.now(timezone.utc).isoformat(),
                })
        except Exception as e:
            print(f"[warn] remotive({cat}): {e}", file=sys.stderr)
    return jobs


def scan_remoteok() -> list[dict]:
    jobs = []
    try:
        data = fetch_json("https://remoteok.com/api")
        for item in data[1:70]:
            if not isinstance(item, dict):
                continue
            title = (item.get("position") or "").strip()
            company = (item.get("company") or "").strip()
            location = item.get("location") or "Worldwide Remote"
            tags = item.get("tags") or []
            desc = strip_html(item.get("description", ""))
            url = item.get("url") or ""
            if not title or not url:
                continue
            score, matched = score_job(title, desc, location, tags)
            if score < 2.2:
                continue
            region = detect_region(location, title, desc, "global")
            jobs.append({
                "id": make_id("remoteok", url, title),
                "title": title,
                "company": company or "Unknown",
                "location": location,
                "region": region,
                "source": "RemoteOK",
                "url": url,
                "score": score,
                "matched_skills": matched,
                "summary": desc[:260],
                "posted_at": item.get("date") or datetime.now(timezone.utc).isoformat(),
            })
    except Exception as e:
        print(f"[warn] remoteok: {e}", file=sys.stderr)
    return jobs


def scan_weworkremotely() -> list[dict]:
    jobs = []
    try:
        xml_text = fetch_text("https://weworkremotely.com/categories/remote-devops-sysadmin-jobs.rss")
        root = ET.fromstring(xml_text)
        for item in root.findall(".//item")[:40]:
            raw_title = (item.findtext("title") or "").strip()
            link = (item.findtext("link") or "").strip()
            desc = strip_html(item.findtext("description") or "")
            pub_date = item.findtext("pubDate") or datetime.now(timezone.utc).isoformat()
            if ":" in raw_title:
                company, title = [p.strip() for p in raw_title.split(":", 1)]
            else:
                company, title = "WeWorkRemotely", raw_title
            if not title or not link:
                continue
            score, matched = score_job(title, desc, "Remote", [])
            if score < 2.0:
                continue
            jobs.append({
                "id": make_id("wwr", link, title),
                "title": title,
                "company": company,
                "location": "Remote",
                "region": detect_region("Remote", title, desc, "global"),
                "source": "WeWorkRemotely",
                "url": link,
                "score": score,
                "matched_skills": matched,
                "summary": desc[:260],
                "posted_at": pub_date,
            })
    except Exception as e:
        print(f"[warn] wwr: {e}", file=sys.stderr)
    return jobs


def scan_jobspy_optional() -> list[dict]:
    """
    python-jobspy kuruluysa LinkedIn & Indeed üzerinden Türkiye ve Avusturya/DACH tarar.
    Kurulu değilse sessizce atlar (diğer kaynaklar çalışmaya devam eder).
    """
    jobs = []
    try:
        from jobspy import scrape_jobs  # type: ignore
    except Exception:
        return jobs

    queries = [
        ("Network Security", "Turkey", "turkey", ["linkedin", "indeed"]),
        ("System Administrator", "Turkey", "turkey", ["linkedin", "indeed"]),
        ("Network Security", "Austria", "dach", ["linkedin", "indeed"]),
        ("IT Infrastructure", "Germany", "dach", ["linkedin"]),
    ]

    for term, country, region, sites in queries:
        try:
            df = scrape_jobs(
                site_name=sites,
                search_term=term,
                location=country,
                results_wanted=10,
                hours_old=168,
                country_indeed=country,
            )
            if df is None or df.empty:
                continue
            for _, row in df.iterrows():
                title = str(row.get("title") or "").strip()
                company = str(row.get("company") or "Unknown").strip()
                location = str(row.get("location") or country).strip()
                url = str(row.get("job_url") or "").strip()
                desc = strip_html(str(row.get("description") or ""))
                site = str(row.get("site") or "JobSpy").title()
                if not title or not url or url == "nan":
                    continue
                score, matched = score_job(title, desc, location, [])
                if score < 2.0:
                    continue
                jobs.append({
                    "id": make_id(site.lower(), url, title),
                    "title": title,
                    "company": company,
                    "location": location,
                    "region": region,
                    "source": f"{site} ({country})",
                    "url": url,
                    "score": score,
                    "matched_skills": matched,
                    "summary": desc[:260],
                    "posted_at": datetime.now(timezone.utc).isoformat(),
                })
        except Exception as e:
            print(f"[warn] jobspy({term}/{country}): {e}", file=sys.stderr)
    return jobs


def load_existing() -> dict:
    if DATA_FILE.exists():
        try:
            return json.loads(DATA_FILE.read_text(encoding="utf-8"))
        except Exception:
            pass
    return {"last_scan_at": None, "sources_checked": [], "jobs": []}


def main():
    existing = load_existing()
    existing_by_id = {j["id"]: j for j in existing.get("jobs", []) if "id" in j}
    dismissed_ids = set(existing.get("dismissed_ids", []))

    collected = []
    sources_checked = ["Arbeitnow (DACH/EU)", "Remotive", "RemoteOK", "WeWorkRemotely"]

    collected.extend(scan_arbeitnow())
    collected.extend(scan_remotive())
    collected.extend(scan_remoteok())
    collected.extend(scan_weworkremotely())

    jobspy_jobs = scan_jobspy_optional()
    if jobspy_jobs:
        sources_checked.append("JobSpy (LinkedIn/Indeed TR & DACH)")
        collected.extend(jobspy_jobs)

    added = 0
    for job in collected:
        jid = job["id"]
        if jid in dismissed_ids:
            continue
        if jid in existing_by_id:
            # Kullanıcının durum, not ve ön yazı bilgilerini koru
            prev = existing_by_id[jid]
            prev["score"] = max(prev.get("score", 0), job["score"])
            prev["matched_skills"] = job["matched_skills"] or prev.get("matched_skills", [])
        else:
            job["status"] = "new"
            job["notes"] = ""
            job["cover_letter"] = ""
            job["ats_tips"] = []
            existing_by_id[jid] = job
            added += 1

    merged = sorted(
        existing_by_id.values(),
        key=lambda x: (x.get("score", 0), x.get("posted_at", "")),
        reverse=True,
    )[:250]

    payload = {
        "last_scan_at": datetime.now(timezone.utc).isoformat(),
        "sources_checked": sources_checked,
        "total_jobs": len(merged),
        "new_added": added,
        "dismissed_ids": sorted(dismissed_ids),
        "jobs": merged,
    }

    DATA_FILE.parent.mkdir(parents=True, exist_ok=True)
    DATA_FILE.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")

    print(json.dumps({
        "ok": True,
        "total_jobs": len(merged),
        "new_added": added,
        "sources_checked": sources_checked,
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
