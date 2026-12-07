import express from 'express';
import fs from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import fetch from 'node-fetch';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, '..');
const SECRETS_DIR = path.join(SERVER_DIR, 'secrets');
const DATA_DIR = path.join(SERVER_DIR, 'data');
const AUTOPILOT_DIR = path.join(SERVER_DIR, 'autopilot');
const LOG_FILE = path.join(AUTOPILOT_DIR, 'logs', 'autopilot.log');

const REMINDERS_FILE = path.join(DATA_DIR, 'social-reminders.json');

const DEFAULT_REMINDERS = [
  {
    id: 'rem-dalaman-ig-bio',
    title: '@dalamanairportsuites Instagram Profil Adı & Bio SEO',
    remind_at: '2026-12-08 18:00',
    copy_text: "Ad: Dalaman Airport Suites | Havalimanı 5 Dk\n\nBio:\n✈️ Dalaman Havalimanı'na 5 Dk · 7/24 Self Check-in (Keybox)\n🏡 Göcek 15 dk · Sarsala 18 dk · Sarıgerme 20 dk\n💬 Komisyonsuz direkt rezervasyon 👇\n\nLink: https://dalamanairportsuites.com",
    done: false,
    notified: false,
  },
  {
    id: 'rem-yt-related-videos',
    title: 'YouTube Studio İlişkili Video Köprüleri (4 Tık)',
    remind_at: '2026-12-11 18:00',
    copy_text: '@golgesiber: 3rLLSy9iF9w -> NotPetya Belgeseli (s2GhFPqRf3k)\n@gecelore: OiSOxYypz14, bVxbLcP0UUA, oU9E6UcXlLY -> EP04 Kirke Belgeseli (RVr573_05f8)',
    done: false,
    notified: false,
  },
];

const readReminders = () => {
  if (!fs.existsSync(REMINDERS_FILE)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    fs.writeFileSync(REMINDERS_FILE, JSON.stringify(DEFAULT_REMINDERS, null, 2));
    return DEFAULT_REMINDERS;
  }
  try {
    return JSON.parse(fs.readFileSync(REMINDERS_FILE, 'utf8'));
  } catch {
    return DEFAULT_REMINDERS;
  }
};

const writeReminders = (list) => {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  fs.writeFileSync(REMINDERS_FILE, JSON.stringify(list, null, 2));
};

const SAFE_SEG = /^[a-zA-Z0-9._-]+$/;
let overviewCache = { ts: 0, data: null };
const CACHE_TTL_MS = 45000;

const parseEnvFile = (filePath) => {
  const out = {};
  if (!fs.existsSync(filePath)) return out;
  for (const line of fs.readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const s = line.trim();
    if (!s || s.startsWith('#') || !s.includes('=')) continue;
    const idx = s.indexOf('=');
    out[s.slice(0, idx).trim()] = s.slice(idx + 1).trim().replace(/^["']|["']$/g, '');
  }
  return out;
};

const getNcConfig = () => {
  const env = {
    ...parseEnvFile(path.join(SECRETS_DIR, 'autopilot.env')),
    ...parseEnvFile(path.join(SECRETS_DIR, 'instagram.env')),
  };
  return {
    url: (process.env.NC_URL || env.NC_URL || '').replace(/\/+$/, ''),
    user: process.env.NC_USER || env.NC_USER || '',
    pass: process.env.NC_APP_PASS || env.NC_APP_PASS || '',
  };
};

const ncAuthHeader = (nc) =>
  'Basic ' + Buffer.from(`${nc.user}:${nc.pass}`).toString('base64');

const webdavUrl = (nc, relPath) => {
  const encoded = relPath
    .split('/')
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join('/');
  return `${nc.url}/remote.php/dav/files/${encodeURIComponent(nc.user)}/${encoded}`;
};

const listWebdavFolders = async (nc, relBase) => {
  if (!nc.url || !nc.user || !nc.pass) return [];
  const res = await fetch(`${webdavUrl(nc, relBase)}/`, {
    method: 'PROPFIND',
    signal: AbortSignal.timeout(8000),
    headers: {
      Authorization: ncAuthHeader(nc),
      Depth: '1',
      'Content-Type': 'application/xml',
    },
    body: '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>',
  });
  if (!res.ok) throw new Error(`WebDAV PROPFIND ${relBase} HTTP ${res.status}`);
  const xml = await res.text();
  const blocks = xml.split(/<d:response>/i).slice(1);
  const folders = [];
  const baseNorm = `/${relBase.replace(/^\/|\/$/g, '')}`;
  for (const b of blocks) {
    if (!/<d:collection\s*\/>/i.test(b)) continue;
    const m = b.match(/<d:href>([^<]+)<\/d:href>/i);
    if (!m) continue;
    const href = decodeURIComponent(m[1]).replace(/\/+$/, '');
    const name = href.split('/').pop();
    if (!name || href.endsWith(baseNorm) || name.startsWith('.') || name === '_YAYINLANDI') continue;
    folders.push(name);
  }
  return folders.sort();
};

const readWebdavJson = async (nc, relPath) => {
  try {
    const res = await fetch(webdavUrl(nc, relPath), {
      signal: AbortSignal.timeout(6000),
      headers: { Authorization: ncAuthHeader(nc) },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
};

const writeWebdavJson = async (nc, relPath, obj) => {
  const res = await fetch(webdavUrl(nc, relPath), {
    method: 'PUT',
    headers: {
      Authorization: ncAuthHeader(nc),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(obj, null, 2),
  });
  if (!res.ok) throw new Error(`WebDAV PUT failed (${res.status})`);
};

const deleteWebdavPath = async (nc, relPath) => {
  const res = await fetch(webdavUrl(nc, relPath), {
    method: 'DELETE',
    headers: { Authorization: ncAuthHeader(nc) },
  });
  if (!res.ok && res.status !== 404) throw new Error(`WebDAV DELETE failed (${res.status})`);
};

export function createSocialStudioRouter(authenticateToken) {
  const router = express.Router();

  // GET /api/social/overview — Queue, Archive, Analytics, Live Logs (with 45s cache & graceful timeout)
  router.get('/overview', authenticateToken, async (req, res) => {
    try {
      const force = req.query.force === '1';
      if (!force && overviewCache.data && Date.now() - overviewCache.ts < CACHE_TTL_MS) {
        return res.json(overviewCache.data);
      }

      const nc = getNcConfig();
      const configured = Boolean(nc.url && nc.user && nc.pass);

      let queued = [];
      let published = [];
      let webdav_error = null;

      if (configured) {
        try {
          const qFolders = await listWebdavFolders(nc, '_YAYIN_KUYRUGU');
          const qItems = await Promise.all(
            qFolders.map(async (folder) => {
              const post = await readWebdavJson(nc, `_YAYIN_KUYRUGU/${folder}/post.json`);
              return post ? { ...post, folder, scope: 'queue' } : null;
            })
          );
          queued = qItems.filter(Boolean).sort((a, b) => (a.publish_at || '').localeCompare(b.publish_at || ''));

          const aFolders = (await listWebdavFolders(nc, '_YAYIN_KUYRUGU/_YAYINLANDI')).slice(-12).reverse();
          const aItems = await Promise.all(
            aFolders.map(async (folder) => {
              const post = await readWebdavJson(nc, `_YAYIN_KUYRUGU/_YAYINLANDI/${folder}/post.json`);
              return post ? { ...post, folder, scope: 'archive' } : null;
            })
          );
          published = aItems.filter(Boolean);
        } catch (wdErr) {
          webdav_error = wdErr.message;
          console.error('WebDAV scan warning:', wdErr.message);
        }
      }

      const analyticsFile = path.join(DATA_DIR, 'social-analytics.json');
      const analytics = fs.existsSync(analyticsFile)
        ? JSON.parse(fs.readFileSync(analyticsFile, 'utf8'))
        : { updated_at: null, instagram: {}, youtube: {}, ab_winners: {}, shorts_to_long_radar: [] };

      const healthFile = path.join(DATA_DIR, 'social-health.json');
      const health = fs.existsSync(healthFile)
        ? JSON.parse(fs.readFileSync(healthFile, 'utf8'))
        : { checked_at: null, overall: 'unknown', checks: [], overdue: [] };

      const weeklyFile = path.join(DATA_DIR, 'weekly-briefing.json');
      const weekly_briefing = fs.existsSync(weeklyFile)
        ? JSON.parse(fs.readFileSync(weeklyFile, 'utf8'))
        : null;

      const reminders = readReminders();

      let logs = [];
      if (fs.existsSync(LOG_FILE)) {
        logs = fs.readFileSync(LOG_FILE, 'utf8').split(/\r?\n/).filter(Boolean).slice(-50);
      }

      const payload = {
        configured,
        webdav_error,
        autopilot_mode: process.platform === 'linux' ? 'proxmox-lxc-systemd' : 'local-dev',
        counts: {
          pending_approval: queued.filter((x) => x.status === 'pending_approval').length,
          queued: queued.filter((x) => x.status !== 'pending_approval').length,
          published: published.length,
        },
        queued,
        published,
        analytics,
        health,
        weekly_briefing,
        reminders,
        logs,
      };
      overviewCache = { ts: Date.now(), data: payload };
      res.json(payload);
    } catch (error) {
      console.error('Social Overview Error:', error);
      res.status(500).json({ error: 'Sosyal Stüdyo verileri yüklenemedi.' });
    }
  });

  // POST /api/social/action — Approve, Pause, Reschedule, Publish Now, Delete
  router.post('/action', authenticateToken, async (req, res) => {
    if (req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Bu işlem için admin yetkisi gerekir.' });
    }
    try {
      const { action, folder, scope = 'queue', publish_at } = req.body || {};
      if (!folder || !SAFE_SEG.test(folder)) {
        return res.status(400).json({ error: 'Geçersiz paket klasör adı.' });
      }
      const nc = getNcConfig();
      const baseRel = scope === 'archive' ? `_YAYIN_KUYRUGU/_YAYINLANDI/${folder}` : `_YAYIN_KUYRUGU/${folder}`;

      if (action === 'delete') {
        await deleteWebdavPath(nc, baseRel);
        overviewCache.ts = 0;
        return res.json({ success: true, message: `${folder} sunucudan silindi.` });
      }

      const post = await readWebdavJson(nc, `${baseRel}/post.json`);
      if (!post) return res.status(404).json({ error: 'post.json bulunamadı.' });

      if (action === 'approve') {
        post.status = 'queued';
        await writeWebdavJson(nc, `${baseRel}/post.json`, post);
        overviewCache.ts = 0;
        return res.json({ success: true, post });
      }
      if (action === 'pause') {
        post.status = 'paused';
        await writeWebdavJson(nc, `${baseRel}/post.json`, post);
        overviewCache.ts = 0;
        return res.json({ success: true, post });
      }
      if (action === 'reschedule' && typeof publish_at === 'string' && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(publish_at)) {
        post.publish_at = publish_at;
        await writeWebdavJson(nc, `${baseRel}/post.json`, post);
        overviewCache.ts = 0;
        return res.json({ success: true, post });
      }
      if (action === 'publish_now') {
        const py = process.platform === 'linux' ? 'python3' : 'python';
        const script = path.join(AUTOPILOT_DIR, 'lxc_social_autopilot.py');
        execFile(py, [script, '--publish-now', folder], { timeout: 300000 }, (err) => {
          if (err) console.error('Publish-now error:', err.message);
        });
        return res.json({ success: true, message: `${folder} hemen yayına alındı (arka planda işleniyor).` });
      }

      return res.status(400).json({ error: 'Desteklenmeyen aksiyon.' });
    } catch (error) {
      console.error('Social Action Error:', error);
      res.status(500).json({ error: 'İşlem sırasında hata oluştu.' });
    }
  });

  // POST /api/social/run-autopilot — Trigger immediate dispatch/analytics/health/briefing refresh
  router.post('/run-autopilot', authenticateToken, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin yetkisi gerekir.' });
    const modeMap = {
      analytics: '--analytics',
      health: '--health',
      'weekly-briefing': '--weekly-briefing',
      'tg-poll': '--tg-poll',
      dispatch: '--dispatch',
    };
    const flag = modeMap[req.body?.mode] || '--dispatch';
    overviewCache.ts = 0;
    const py = process.platform === 'linux' ? 'python3' : 'python';
    const script = path.join(AUTOPILOT_DIR, 'lxc_social_autopilot.py');
    execFile(py, [script, flag], { timeout: 300000 }, (err) => {
      if (err) console.error('Manual autopilot error:', err.message);
    });
    res.json({ success: true, message: `Otopilot (${flag}) tetiklendi.` });
  });

  // GET /api/social/media/:scope/:folder/:file — Stream or Download from Nextcloud
  router.get('/media/:scope/:folder/:file', authenticateToken, async (req, res) => {
    try {
      const { scope, folder, file } = req.params;
      if (!['queue', 'archive'].includes(scope) || !SAFE_SEG.test(folder) || !SAFE_SEG.test(file)) {
        return res.status(400).json({ error: 'Geçersiz medya yolu.' });
      }
      const nc = getNcConfig();
      const rel = scope === 'archive'
        ? `_YAYIN_KUYRUGU/_YAYINLANDI/${folder}/${file}`
        : `_YAYIN_KUYRUGU/${folder}/${file}`;

      const headers = { Authorization: ncAuthHeader(nc) };
      if (req.headers.range) headers.Range = req.headers.range;

      const upstream = await fetch(webdavUrl(nc, rel), { headers });
      if (!upstream.ok && upstream.status !== 206) {
        return res.status(upstream.status).json({ error: 'Medya dosyası bulunamadı.' });
      }

      res.status(upstream.status);
      for (const h of ['content-type', 'content-length', 'content-range', 'accept-ranges']) {
        const val = upstream.headers.get(h);
        if (val) res.setHeader(h, val);
      }
      if (req.query.download === '1') {
        res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
      }
      upstream.body.pipe(res);
    } catch (error) {
      console.error('Social Media Stream Error:', error);
      res.status(500).json({ error: 'Medya akışı başarısız.' });
    }
  });

  // Reminders CRUD (Manual Tasks + Proxmox LXC Telegram @d8el_bot Alerts)
  router.post('/reminders', authenticateToken, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin yetkisi gerekir.' });
    const { title, remind_at = '', copy_text = '' } = req.body || {};
    if (!title || typeof title !== 'string') return res.status(400).json({ error: 'Başlık zorunlu.' });
    const list = readReminders();
    const item = {
      id: `rem-${Date.now()}`,
      title: title.trim().slice(0, 140),
      remind_at: String(remind_at || '').trim(),
      copy_text: String(copy_text || '').trim().slice(0, 1200),
      done: false,
      notified: false,
    };
    list.unshift(item);
    writeReminders(list);
    overviewCache.ts = 0;
    res.json({ success: true, item, reminders: list });
  });

  router.patch('/reminders/:id', authenticateToken, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin yetkisi gerekir.' });
    const list = readReminders();
    const target = list.find((x) => x.id === req.params.id);
    if (!target) return res.status(404).json({ error: 'Hatırlatıcı bulunamadı.' });
    if (typeof req.body?.done === 'boolean') target.done = req.body.done;
    writeReminders(list);
    overviewCache.ts = 0;
    res.json({ success: true, item: target, reminders: list });
  });

  router.delete('/reminders/:id', authenticateToken, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin yetkisi gerekir.' });
    const list = readReminders().filter((x) => x.id !== req.params.id);
    writeReminders(list);
    overviewCache.ts = 0;
    res.json({ success: true, reminders: list });
  });

  return router;
}
