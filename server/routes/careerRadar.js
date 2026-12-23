import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import fetch from 'node-fetch';
import { execFile } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, '..');
const ROOT_DIR = path.resolve(SERVER_DIR, '..');
const DATA_FILE = path.join(SERVER_DIR, 'data', 'career_radar.json');
const SCANNER_SCRIPT = path.join(ROOT_DIR, 'scripts', 'job_radar_scanner.py');

const PYTHON_BIN = process.env.PYTHON_BIN || (
  process.platform === 'win32'
    ? 'C:\\Users\\MrCoolice\\AppData\\Local\\Programs\\Python\\Python312\\python.exe'
    : 'python3'
);

const GATEWAY_URL = process.env.ANTIGRAVITY_GATEWAY_URL || 'http://127.0.0.1:51000/v1/chat/completions';

const CANDIDATE_PROFILE = {
  name: 'Ulaş ÖZBEK',
  title_en: 'Senior Infrastructure & Network Security Architect | IT Operations Leader',
  title_tr: 'Kıdemli Bilişim Altyapı ve Ağ Güvenliği Mimarı | BT Operasyon Yöneticisi',
  location: 'Fethiye, Muğla, Türkiye (Remote / Hybrid / Relocation)',
  experience_years: '20+ years (Austria: Vizrt, Tiroler Soziale Dienste; Turkey: Gözen Air, Kepez Municipality)',
  core_skills: [
    'OPNsense 26.7+ MVC (Author of OPNsense 2026 Enterprise Network Security Handbook)',
    'Fortinet FortiGate (45+ branch overhaul), VyOS, Sophos XDR, Suricata IPS/IDS, 802.1Q VLAN, CARP HA',
    'Proxmox VE 8, Proxmox Backup Server (30.49x dedup), ZFS, VMware ESXi',
    'Cloudflare Zero Trust (cloudflared tunnels, WAF, Zero-Port architecture)',
    'Microsoft Entra ID (Azure AD), M365, Active Directory, Intune, JumpCloud',
    'Ubiquiti UniFi (450+ APs), 3CX VoIP, Graylog SIEM, Wazuh HIDS, LibreNMS, NIS 2 Audits'
  ],
  languages: 'Turkish (Native), English (Full Professional), German (A1 / 7+ yrs Austria)'
};

const QUICK_PORTALS = [
  {
    region: 'turkey',
    name: 'Kariyer.net — Ağ Güvenliği / Altyapı',
    url: 'https://www.kariyer.net/is-ilanlari?kw=a%C4%9F%20g%C3%BCvenli%C4%9Fi%20firewall',
    badge: 'TR #1'
  },
  {
    region: 'turkey',
    name: 'Kariyer.net — BT Yöneticisi / Sistem',
    url: 'https://www.kariyer.net/is-ilanlari?kw=sistem%20ve%20a%C4%9F%20y%C3%B6neticisi',
    badge: 'TR #1'
  },
  {
    region: 'turkey',
    name: 'LinkedIn TR — Network Security / Infra',
    url: 'https://www.linkedin.com/jobs/search/?keywords=Network%20Security%20OR%20FortiGate%20OR%20Infrastructure&location=Turkey',
    badge: 'LinkedIn TR'
  },
  {
    region: 'turkey',
    name: 'Techcareer.net — Siber Güvenlik & DevOps',
    url: 'https://www.techcareer.net/jobs',
    badge: 'TR Tech'
  },
  {
    region: 'dach',
    name: 'Karriere.at — Network / Security (Avusturya)',
    url: 'https://www.karriere.at/jobs/network-security',
    badge: 'AT #1'
  },
  {
    region: 'dach',
    name: 'StepStone.at — IT Infrastructure Lead',
    url: 'https://www.stepstone.at/jobs/it-infrastructure',
    badge: 'DACH'
  },
  {
    region: 'global',
    name: 'LinkedIn — Global Remote Security Architect',
    url: 'https://www.linkedin.com/jobs/search/?keywords=Network%20Security%20Architect%20OR%20IT%20Infrastructure%20Lead&f_WT=2',
    badge: 'Global Remote'
  }
];

const readStore = () => {
  if (!fs.existsSync(DATA_FILE)) {
    return { last_scan_at: null, sources_checked: [], total_jobs: 0, jobs: [] };
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch {
    return { last_scan_at: null, sources_checked: [], total_jobs: 0, jobs: [] };
  }
};

const writeStore = (data) => {
  const dir = path.dirname(DATA_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
};

export function createCareerRadarRouter(authenticateToken) {
  const router = express.Router();

  // GET /api/career/overview
  router.get('/overview', authenticateToken, (req, res) => {
    const store = readStore();
    const jobs = store.jobs || [];
    const stats = {
      total: jobs.length,
      hot_matches: jobs.filter((j) => (j.score || 0) >= 3.8).length,
      applied: jobs.filter((j) => j.status === 'applied').length,
      interview: jobs.filter((j) => j.status === 'interview' || j.status === 'offer').length,
      by_region: {
        turkey: jobs.filter((j) => j.region === 'turkey').length,
        dach: jobs.filter((j) => j.region === 'dach').length,
        global: jobs.filter((j) => j.region === 'global').length,
      }
    };
    res.json({
      last_scan_at: store.last_scan_at,
      sources_checked: store.sources_checked || [],
      stats,
      profile: CANDIDATE_PROFILE,
      quick_portals: QUICK_PORTALS,
      jobs
    });
  });

  // POST /api/career/scan — Python ilan tarayıcıyı tetikler
  router.post('/scan', authenticateToken, (req, res) => {
    execFile(PYTHON_BIN, [SCANNER_SCRIPT], { timeout: 60000 }, (err, stdout, stderr) => {
      if (err) {
        console.error('Career Scan Error:', err, stderr);
        return res.status(500).json({
          error: 'İlan taraması çalıştırılamadı.',
          detail: stderr || err.message
        });
      }
      const store = readStore();
      let summary = {};
      try {
        summary = JSON.parse(stdout.trim().split('\n').pop());
      } catch {
        summary = { ok: true };
      }
      res.json({
        success: true,
        summary,
        last_scan_at: store.last_scan_at,
        total_jobs: (store.jobs || []).length
      });
    });
  });

  // POST /api/career/jobs/manual — Kariyer.net veya LinkedIn'den manuel ilan ekleme
  router.post('/jobs/manual', authenticateToken, (req, res) => {
    const { title, company, location, region, source, url, summary } = req.body || {};
    if (!title || !company) {
      return res.status(400).json({ error: 'Pozisyon adı ve şirket zorunludur.' });
    }
    const store = readStore();
    const id = crypto.createHash('sha256').update(`manual|${title}|${company}|${Date.now()}`).digest('hex').slice(0, 14);
    const newJob = {
      id,
      title: String(title).trim(),
      company: String(company).trim(),
      location: String(location || 'Türkiye / Remote').trim(),
      region: ['turkey', 'dach', 'global'].includes(region) ? region : 'turkey',
      source: String(source || 'Kariyer.net').trim(),
      url: String(url || '').trim(),
      score: 4.5,
      matched_skills: ['manuel-eklendi'],
      summary: String(summary || '').trim(),
      posted_at: new Date().toISOString(),
      status: 'saved',
      notes: '',
      cover_letter: '',
      ats_tips: []
    };
    store.jobs = [newJob, ...(store.jobs || [])];
    store.total_jobs = store.jobs.length;
    writeStore(store);
    res.json({ success: true, job: newJob });
  });

  // PATCH /api/career/jobs/:id — Durum & not güncelleme
  router.patch('/jobs/:id', authenticateToken, (req, res) => {
    const { id } = req.params;
    const { status, notes } = req.body || {};
    const store = readStore();
    const idx = (store.jobs || []).findIndex((j) => j.id === id);
    if (idx === -1) return res.status(404).json({ error: 'İlan bulunamadı.' });

    const allowed = ['new', 'saved', 'applied', 'interview', 'offer', 'rejected'];
    if (status && allowed.includes(status)) store.jobs[idx].status = status;
    if (typeof notes === 'string') store.jobs[idx].notes = notes;
    store.jobs[idx].updated_at = new Date().toISOString();

    writeStore(store);
    res.json({ success: true, job: store.jobs[idx] });
  });

  // DELETE /api/career/jobs/:id — İlanı siler ve dismissed_ids'e ekleyerek tekrar gelmesini engeller
  router.delete('/jobs/:id', authenticateToken, (req, res) => {
    const { id } = req.params;
    const store = readStore();
    const dismissed = new Set(store.dismissed_ids || []);
    dismissed.add(id);
    store.dismissed_ids = Array.from(dismissed);
    store.jobs = (store.jobs || []).filter((j) => j.id !== id);
    store.total_jobs = store.jobs.length;
    writeStore(store);
    res.json({ success: true });
  });

  // POST /api/career/jobs/:id/tailor — İlana özel ATS Ön Yazı & CV İpuçları ($0 Gateway + Fallback)
  router.post('/jobs/:id/tailor', authenticateToken, async (req, res) => {
    const { id } = req.params;
    const lang = req.body?.lang === 'tr' ? 'tr' : 'en';
    const store = readStore();
    const idx = (store.jobs || []).findIndex((j) => j.id === id);
    if (idx === -1) return res.status(404).json({ error: 'İlan bulunamadı.' });

    const job = store.jobs[idx];
    const prompt = lang === 'tr'
      ? `Aday: ${CANDIDATE_PROFILE.name} (${CANDIDATE_PROFILE.title_tr}). Deneyim: ${CANDIDATE_PROFILE.experience_years}. Yetkinlikler: ${CANDIDATE_PROFILE.core_skills.join('; ')}.
Hedef İlan: ${job.title} @ ${job.company} (${job.location}). Özet: ${job.summary || 'Belirtilmedi'}.
Bu ilan için:
1) Kısa, kendinden emin, yapay zeka klişelerinden uzak 1 paragraflık Türkçe ön yazı (Cover Letter) yaz.
2) CV'de öne çıkarılması gereken 4 somut ATS anahtar kelime/madde listele.
JSON formatında dön: {"cover_letter": "...", "ats_tips": ["...", "..."]}`
      : `Candidate: ${CANDIDATE_PROFILE.name} (${CANDIDATE_PROFILE.title_en}). Experience: ${CANDIDATE_PROFILE.experience_years}. Core skills: ${CANDIDATE_PROFILE.core_skills.join('; ')}.
Target Role: ${job.title} @ ${job.company} (${job.location}). Summary: ${job.summary || 'Not provided'}.
Generate:
1) A concise, high-impact 1-paragraph Cover Letter in English (no AI clichés).
2) 4 concrete ATS keywords/bullets to highlight on the CV.
Return strictly JSON: {"cover_letter": "...", "ats_tips": ["...", "..."]}`;

    let coverLetter = '';
    let atsTips = [];

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 18000);
      const gwResp = await fetch(GATEWAY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'groq-gpt-oss-120b',
          messages: [{ role: 'user', content: prompt }],
          temperature: 0.4
        }),
        signal: controller.signal
      });
      clearTimeout(timer);

      if (gwResp.ok) {
        const data = await gwResp.json();
        const raw = data?.choices?.[0]?.message?.content || '';
        const jsonMatch = raw.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          const parsed = JSON.parse(jsonMatch[0]);
          coverLetter = parsed.cover_letter || '';
          atsTips = Array.isArray(parsed.ats_tips) ? parsed.ats_tips : [];
        }
      }
    } catch {
      // Gateway kapalıysa temiz deterministik fallback üret
    }

    if (!coverLetter) {
      if (lang === 'tr') {
        coverLetter = `${job.company} bünyesindeki ${job.title} pozisyonu için başvuruyorum. Avusturya (Vizrt Software, Tiroler Soziale Dienste) ve Türkiye’de 20 yılı aşkın kurumsal BT operasyonları, FortiGate/OPNsense güvenlik duvarı mimarisi, Proxmox VE sanallaştırma ve Cloudflare Zero Trust deneyimine sahibim. 45 şubeli güvenlik duvarı dönüşümü, 450+ UniFi AP yönetimi ve NIS 2 uyumluluk süreçlerindeki liderliğimi ekibinize doğrudan değer katacak şekilde aktarmak isterim.`;
        atsTips = [
          '45 şubeli FortiGate güvenlik dönüşümü ve 802.1Q VLAN mikro-segmentasyonu vurgula',
          'OPNsense 2026 Kurumsal Ağ Güvenliği El Kitabı yazarlığını öne çıkar',
          'Proxmox VE 8 + PBS (30.49x dedup) ve Cloudflare Zero Trust mimarisini ekle',
          'Avusturya + Türkiye çok uluslu ekip liderliği ve NIS 2 denetim tecrübesini belirt'
        ];
      } else {
        coverLetter = `I am applying for the ${job.title} role at ${job.company}. With 20+ years of international IT infrastructure and network security leadership across Austria (Vizrt Software, Tiroler Soziale Dienste) and Turkey, I specialize in enterprise firewall architecture (FortiGate across 45+ branches, OPNsense 26.7+ MVC), Proxmox VE/PBS virtualization, Microsoft Entra ID, and Cloudflare Zero-Trust engineering. As the author of the 'OPNsense 2026 Enterprise Network Security Handbook', I would welcome the opportunity to bring resilient, zero-port security architecture to your team.`;
        atsTips = [
          'Highlight 45-branch FortiGate overhaul & 802.1Q VLAN micro-segmentation',
          'Feature OPNsense 2026 Enterprise Network Security Handbook authorship',
          'Emphasize Proxmox VE 8 / PBS (30.49x dedup) & Cloudflare Zero Trust',
          'Showcase multi-country Ops Leadership (Austria, Switzerland, Norway, Turkey) & NIS 2'
        ];
      }
    }

    store.jobs[idx].cover_letter = coverLetter;
    store.jobs[idx].ats_tips = atsTips;
    writeStore(store);

    res.json({ success: true, job: store.jobs[idx] });
  });

  return router;
}
