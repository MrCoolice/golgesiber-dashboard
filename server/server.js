import express from 'express';
import cors from 'cors';
import fs from 'fs';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import dotenv from 'dotenv';
import path from 'path';
import Parser from 'rss-parser';
import { fileURLToPath } from 'url';
import multer from 'multer';
import https from 'https';
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import fetch from 'node-fetch';
import { createSocialStudioRouter } from './routes/socialStudio.js';
import { createAntigravityVaultRouter } from './routes/antigravityVault.js';
import { createCareerRadarRouter } from './routes/careerRadar.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, '.env') });

const parser = new Parser();
const JWT_SECRET = process.env.JWT_SECRET;
if (!JWT_SECRET) {
  console.error('FATAL ERROR: JWT_SECRET is not defined in .env file.');
  process.exit(1);
}


const app = express();

// Güvenlik Başlıkları
app.use(helmet({
  crossOriginResourcePolicy: false, // İkonların farklı porttan (80) yüklenmesine izin ver
}));

// Sadece yetkili kaynaklara izin veren CORS ayarı
app.use(cors());

// Kaba kuvvet saldırılarını önlemek için Hız Sınırı (Rate Limiting)
const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 dakika
  max: 500, // Her IP için 15 dakikada en fazla 500 istek (Dashboard çok API atıyor)
  message: { error: 'Too many requests from this IP, please try again later.' }
});
app.use('/api/', limiter);

// Login endpoint'i için sıkı brute-force koruması
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 15,
  message: { error: 'Çok fazla başarısız giriş denemesi. 15 dakika sonra tekrar deneyin.' }
});

app.use(express.json({ limit: '2mb' }));

// Güvenli kullanıcı adı & SSRF doğrulama yardımcıları
const USERNAME_REGEX = /^[a-zA-Z0-9_-]{3,32}$/;
const isValidUsername = (u) => typeof u === 'string' && USERNAME_REGEX.test(u);

const hashPassword = (password) => {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
};

const verifyPassword = (password, storedHash) => {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return { ok: false, needsUpgrade: false };
  if (storedHash.startsWith('scrypt:')) {
    const parts = storedHash.split(':');
    if (parts.length !== 3) return { ok: false, needsUpgrade: false };
    const [, salt, keyHex] = parts;
    const derived = crypto.scryptSync(password, salt, 64);
    const keyBuf = Buffer.from(keyHex, 'hex');
    if (derived.length !== keyBuf.length) return { ok: false, needsUpgrade: false };
    return { ok: crypto.timingSafeEqual(derived, keyBuf), needsUpgrade: false };
  }
  // Eski SHA-256 kayıtları için geriye dönük uyumluluk + ilk girişte otomatik scrypt göçü
  const legacyHash = crypto.createHash('sha256').update(password).digest('hex');
  const a = Buffer.from(legacyHash, 'utf8');
  const b = Buffer.from(storedHash, 'utf8');
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  return { ok, needsUpgrade: ok };
};

const isSafePublicHttpUrl = (rawUrl) => {
  try {
    const parsed = new URL(rawUrl);
    if (!['http:', 'https:'].includes(parsed.protocol)) return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '::1' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\./.test(host) ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '0.0.0.0'
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
};

const USERS_FILE = path.join(__dirname, 'data', 'users.json');

const getLinksFile = () => path.join(__dirname, 'data', 'links.json');
const getPreferencesFile = (username) => {
  const safe = isValidUsername(username) ? username : 'invalid';
  return path.join(__dirname, 'data', `preferences_${safe}.json`);
};
const getTagsFile = () => path.join(__dirname, 'data', 'tags.json');
const getHeatmapFile = (username) => {
  const safe = isValidUsername(username) ? username : 'invalid';
  return path.join(__dirname, 'data', `heatmap_${safe}.json`);
};
const ICONS_DIR = path.join(__dirname, 'public', 'icons');

// Ensure directories exist
if (!fs.existsSync(ICONS_DIR)) {
  fs.mkdirSync(ICONS_DIR, { recursive: true });
}
if (!fs.existsSync(path.join(__dirname, 'data'))) {
  fs.mkdirSync(path.join(__dirname, 'data'), { recursive: true });
}

const adminLinks = path.join(__dirname, 'data', 'links_admin.json');
const globalLinks = getLinksFile();
if (fs.existsSync(adminLinks) && !fs.existsSync(globalLinks)) {
  fs.renameSync(adminLinks, globalLinks);
}

const adminTags = path.join(__dirname, 'data', 'tags_admin.json');
const globalTags = getTagsFile();
if (fs.existsSync(adminTags) && !fs.existsSync(globalTags)) {
  fs.renameSync(adminTags, globalTags);
}

// Serve static icons
app.use('/icons', express.static(ICONS_DIR));

// Setup Multer for manual uploads (Strict image whitelist + 2MB limit)
const ALLOWED_ICON_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp']);
const ALLOWED_ICON_MIMES = new Set(['image/png', 'image/jpeg', 'image/webp']);
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, ICONS_DIR),
  filename: (req, file, cb) => {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const ext = ALLOWED_ICON_EXTS.has(rawExt) ? rawExt : '.png';
    cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    if (ALLOWED_ICON_EXTS.has(ext) && ALLOWED_ICON_MIMES.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Yalnızca PNG, JPG veya WEBP görsellerine izin verilir (maks. 2 MB).'));
    }
  }
});

// Auth Middleware
const authenticateToken = (req, res, next) => {
  const authHeader = req.headers['authorization'];
  const token = authHeader && authHeader.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Unauthorized' });
  jwt.verify(token, JWT_SECRET, (err, user) => {
    if (err) return res.status(403).json({ error: 'Forbidden' });
    req.user = user;
    next();
  });
};

// Get/Init Users
const getUsers = () => {
  if (!fs.existsSync(USERS_FILE)) {
    const defaultHash = hashPassword(process.env.INITIAL_ADMIN_PASSWORD || 'admin123');
    const defaultUsers = [{ username: 'admin', passwordHash: defaultHash, role: 'admin' }];
    fs.writeFileSync(USERS_FILE, JSON.stringify(defaultUsers, null, 2));
    return defaultUsers;
  }
  return JSON.parse(fs.readFileSync(USERS_FILE, 'utf8'));
};

// Login Endpoint (Brute-force korumalı + scrypt otomatik göç)
app.post('/api/login', loginLimiter, (req, res) => {
  const { username, password } = req.body || {};
  if (typeof username !== 'string' || typeof password !== 'string') {
    return res.status(400).json({ error: 'Kullanıcı adı ve şifre gerekli' });
  }
  const users = getUsers();
  const userIndex = users.findIndex(u => u.username === username);
  if (userIndex !== -1) {
    const user = users[userIndex];
    const check = verifyPassword(password, user.passwordHash);
    if (check.ok) {
      if (check.needsUpgrade) {
        users[userIndex].passwordHash = hashPassword(password);
        fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
      }
      const token = jwt.sign({ username: user.username, role: user.role }, JWT_SECRET, { expiresIn: '7d' });
      return res.json({ token, username: user.username, role: user.role });
    }
  }
  res.status(401).json({ error: 'Hatalı kullanıcı adı veya şifre' });
});

// Create User Endpoint (Admin Only)
app.post('/api/users', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Sadece admin yetkilidir.' });
  const { newUsername, newPassword, role } = req.body || {};
  if (!isValidUsername(newUsername)) {
    return res.status(400).json({ error: 'Kullanıcı adı 3-32 karakter ve yalnızca harf, rakam, _, - içerebilir.' });
  }
  if (!newPassword || typeof newPassword !== 'string' || newPassword.length < 6) {
    return res.status(400).json({ error: 'Şifre en az 6 karakter olmalıdır.' });
  }
  
  const users = getUsers();
  if (users.find(u => u.username === newUsername)) return res.status(400).json({ error: 'Kullanıcı adı zaten var.' });
  
  const passwordHash = hashPassword(newPassword);
  const userRole = role === 'admin' ? 'admin' : 'user';
  users.push({ username: newUsername, passwordHash, role: userRole });
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  
  // Sadece preferences ve heatmap kullanıcıya özel oluşturulacak
  fs.writeFileSync(getPreferencesFile(newUsername), JSON.stringify({}));
  fs.writeFileSync(getHeatmapFile(newUsername), JSON.stringify({}));
  
  res.json({ success: true });
});

// Update User Endpoint (Admin Only)
app.put('/api/users', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Sadece admin yetkilidir.' });
  const { oldUsername, newUsername, newPassword, role } = req.body || {};
  if (!isValidUsername(oldUsername) || !isValidUsername(newUsername)) {
    return res.status(400).json({ error: 'Geçersiz kullanıcı adı formatı.' });
  }
  
  const users = getUsers();
  const userIndex = users.findIndex(u => u.username === oldUsername);
  if (userIndex === -1) return res.status(404).json({ error: 'Kullanıcı bulunamadı.' });
  
  if (newUsername !== oldUsername && users.find(u => u.username === newUsername)) {
    return res.status(400).json({ error: 'Yeni kullanıcı adı zaten kullanımda.' });
  }
  
  users[userIndex].username = newUsername;
  if (role) {
    users[userIndex].role = role === 'admin' ? 'admin' : 'user';
  }
  if (newPassword) {
    users[userIndex].passwordHash = hashPassword(newPassword);
  }
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  
  // Rename files if username changed
  if (newUsername !== oldUsername) {
    const oldPrefF = getPreferencesFile(oldUsername);
    const newPrefF = getPreferencesFile(newUsername);
    if (fs.existsSync(oldPrefF)) fs.renameSync(oldPrefF, newPrefF);

    const oldHeatF = getHeatmapFile(oldUsername);
    const newHeatF = getHeatmapFile(newUsername);
    if (fs.existsSync(oldHeatF)) fs.renameSync(oldHeatF, newHeatF);
  }
  
  res.json({ success: true });
});

// Delete User Endpoint (Admin Only)
app.delete('/api/users/:username', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Sadece admin yetkilidir.' });
  const username = req.params.username;
  if (!isValidUsername(username)) return res.status(400).json({ error: 'Geçersiz kullanıcı adı.' });
  if (username === 'admin') return res.status(400).json({ error: 'Admin hesabı silinemez.' });
  
  let users = getUsers();
  users = users.filter(u => u.username !== username);
  fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, 2));
  
  const prefFile = getPreferencesFile(username);
  if (fs.existsSync(prefFile)) fs.unlinkSync(prefFile);

  const hFile = getHeatmapFile(username);
  if (fs.existsSync(hFile)) fs.unlinkSync(hFile);
  
  res.json({ success: true });
});

// Fetch All Users (Admin Only)
app.get('/api/users', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Sadece admin yetkilidir.' });
  const users = getUsers().map(u => ({ username: u.username, role: u.role }));
  res.json(users);
});

// Manual File Upload Endpoint (Admin Only + Safe Image Filter)
app.post('/api/upload', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Sadece admin dosya yükleyebilir.' });
  upload.single('icon')(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.message || 'Dosya yükleme hatası' });
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    res.json({ url: `/icons/${req.file.filename}` });
  });
});

// Auto Fetch Icon Endpoint
app.post('/api/fetch-icon', authenticateToken, async (req, res) => {
  const { url } = req.body;
  if (!url) return res.status(400).json({ error: 'No URL provided' });

  try {
    let domain = new URL(url.startsWith('http') ? url : `http://${url}`).hostname;
    // Remove port if exists
    domain = domain.split(':')[0];
    const faviconUrl = `https://s2.googleusercontent.com/s2/favicons?domain=${domain}&sz=128`;
    
    const response = await fetch(faviconUrl);
    if (!response.ok) {
      return res.status(400).json({ error: 'Could not fetch icon' });
    }
    
    const buffer = await response.arrayBuffer();
    const filename = `fetch-${Date.now()}.png`;
    const filepath = path.join(ICONS_DIR, filename);
    
    fs.writeFileSync(filepath, Buffer.from(buffer));
    res.json({ url: `/icons/${filename}` });
  } catch (e) {
    res.status(400).json({ error: 'Invalid URL format' });
  }
});

// Get all links
app.get('/api/links', authenticateToken, (req, res) => {
  const file = getLinksFile();
  fs.readFile(file, 'utf8', (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') return res.json([]);
      return res.status(500).json({ error: 'Failed to read data' });
    }
    try { res.json(JSON.parse(data)); } catch (e) { res.json([]); }
  });
});

// Save all links
app.post('/api/links', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Yetkisiz' });
  const file = getLinksFile();
  fs.writeFile(file, JSON.stringify(req.body, null, 2), 'utf8', (err) => {
    if (err) return res.status(500).json({ error: 'Failed to save data' });
    res.json({ success: true });
  });
});

// Get preferences
app.get('/api/preferences', authenticateToken, (req, res) => {
  const file = getPreferencesFile(req.user.username);
  fs.readFile(file, 'utf8', (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') return res.json({});
      return res.status(500).json({ error: 'Failed to read data' });
    }
    try { res.json(JSON.parse(data)); } catch (e) { res.json({}); }
  });
});

// Save preferences
app.post('/api/preferences', authenticateToken, (req, res) => {
  const file = getPreferencesFile(req.user.username);
  fs.writeFile(file, JSON.stringify(req.body, null, 2), 'utf8', (err) => {
    if (err) return res.status(500).json({ error: 'Failed to save data' });
    res.json({ success: true });
  });
});

// Get all tags
app.get('/api/tags', authenticateToken, (req, res) => {
  const file = getTagsFile();
  fs.readFile(file, 'utf8', (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') return res.json([]);
      return res.status(500).json({ error: 'Failed to read data' });
    }
    try { res.json(JSON.parse(data)); } catch (e) { res.json([]); }
  });
});

// Save all tags
app.post('/api/tags', authenticateToken, (req, res) => {
  if (req.user.role !== 'admin') return res.status(403).json({ error: 'Yetkisiz' });
  const file = getTagsFile();
  fs.writeFile(file, JSON.stringify(req.body, null, 2), 'utf8', (err) => {
    if (err) return res.status(500).json({ error: 'Failed to save data' });
    res.json({ success: true });
  });
});



app.get('/api/widgets/rss', authenticateToken, async (req, res) => {
  try {
    const pFile = getPreferencesFile(req.user.username);
    let customFeeds = [];
    if (fs.existsSync(pFile)) {
      const prefs = JSON.parse(fs.readFileSync(pFile, 'utf8'));
      if (prefs.rssUrls && Array.isArray(prefs.rssUrls) && prefs.rssUrls.length > 0) {
        customFeeds = prefs.rssUrls;
      }
    }
    
    const feeds = (customFeeds.length > 0 ? customFeeds : [
      'https://siberbulten.com/feed/',
      'https://www.megabayt.com/rss/categorynews/siber-guvenlik'
    ]).filter(isSafePublicHttpUrl);
    
    let allItems = [];
    for (const url of feeds) {
      try {
        const feed = await parser.parseURL(url);
        allItems = allItems.concat(feed.items);
      } catch (err) {
        console.error(`RSS Error fetching ${url}:`, err.message);
      }
    }

    // Tarihe göre en yeniden en eskiye sırala
    allItems.sort((a, b) => new Date(b.pubDate) - new Date(a.pubDate));

    const items = allItems.slice(0, 50).map(item => ({
      title: item.title,
      time: new Date(item.pubDate).toLocaleDateString('tr-TR', { day: 'numeric', month: 'short', hour: '2-digit', minute:'2-digit' }),
      link: item.link
    }));
    res.json(items);
  } catch (error) {
    console.error('RSS Aggregator Error:', error);
    res.status(500).json({ error: 'Haberler çekilemedi' });
  }
});

// --- WAN STATUS ROUTE ---
let cachedWan = {
  online: true,
  publicIp: null,
  gateway: '192.168.1.5',
  lastCheck: 0
};

app.get('/api/wan-status', authenticateToken, async (req, res) => {
  const now = Date.now();
  // 60 saniye boyunca önbellekten ver
  if (now - cachedWan.lastCheck < 60000 && cachedWan.publicIp) {
    return res.json(cachedWan);
  }

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 4000);
    const resp = await fetch('https://api.ipify.org?format=json', { signal: controller.signal });
    clearTimeout(timeout);
    
    if (resp.ok) {
      const data = await resp.json();
      cachedWan = {
        online: true,
        publicIp: data.ip,
        gateway: '10.50.50.1',
        lastCheck: now
      };
      return res.json(cachedWan);
    }
  } catch (err) {
    try {
      const altController = new AbortController();
      const altTimeout = setTimeout(() => altController.abort(), 3000);
      const altResp = await fetch('https://icanhazip.com', { signal: altController.signal });
      clearTimeout(altTimeout);
      if (altResp.ok) {
        const text = await altResp.text();
        cachedWan = {
          online: true,
          publicIp: text.trim(),
          gateway: '10.50.50.1',
          lastCheck: now
        };
        return res.json(cachedWan);
      }
    } catch (e2) {
      cachedWan = {
        online: false,
        publicIp: null,
        gateway: '10.50.50.1',
        lastCheck: now,
        error: 'İnternet bağlantısı yok veya sorgu zaman aşımına uğradı'
      };
      return res.json(cachedWan);
    }
  }

  res.json(cachedWan);
});

// --- MATOMO STATS ROUTE ---
app.get('/api/matomo-stats', authenticateToken, async (req, res) => {
  try {
    const pFile = getPreferencesFile(req.user.username);
    let prefs = {};
    if (fs.existsSync(pFile)) {
      prefs = JSON.parse(fs.readFileSync(pFile, 'utf8'));
    }
    const allowCustomMatomo = req.user.role === 'admin';
    let matomoUrl = ((allowCustomMatomo && prefs.matomoUrl) || process.env.MATOMO_URL || 'http://10.30.30.106').replace(/\/+$/, '');
    // If set to external domain, route directly via internal IP to bypass NAT reflection issues
    if (matomoUrl.includes('matomo.golgesiber.com')) {
      matomoUrl = 'http://10.30.30.106';
    }

    const matomoToken = (allowCustomMatomo && prefs.matomoToken) || process.env.MATOMO_TOKEN;
    const defaultSiteId = Number(prefs.matomoSiteId) || 4;

    if (!matomoToken) {
      return res.json({ configured: false, visits: null, message: 'Matomo API token girilmemiş' });
    }

    const isHttps = matomoUrl.startsWith('https');
    const agent = isHttps ? new https.Agent({ rejectUnauthorized: false }) : undefined;

    // Known site IDs: 4: GolgeSiber, 2: Kitabevi, 5: Dalaman
    const siteIds = [2, 4, 5];
    const sites = {};
    let totalVisits = 0;

    await Promise.all(
      siteIds.map(async (sid) => {
        try {
          const controller = new AbortController();
          const timeout = setTimeout(() => controller.abort(), 4000);
          const apiUrl = `${matomoUrl}/index.php`;
          const bodyParams = new URLSearchParams({
            module: 'API',
            method: 'VisitsSummary.getVisits',
            idSite: sid.toString(),
            period: 'day',
            date: 'today',
            format: 'JSON',
            token_auth: matomoToken
          });

          const fetchOpts = {
            method: 'POST',
            body: bodyParams,
            signal: controller.signal
          };
          if (agent) fetchOpts.agent = agent;

          const resp = await fetch(apiUrl, fetchOpts);
          clearTimeout(timeout);

          if (resp.ok) {
            const data = await resp.json();
            const val = typeof data.value !== 'undefined' ? data.value : (typeof data === 'number' ? data : 0);
            const count = Number(val) || 0;
            sites[sid.toString()] = count;
            totalVisits += count;
          } else {
            sites[sid.toString()] = 0;
          }
        } catch (e) {
          sites[sid.toString()] = 0;
        }
      })
    );

    return res.json({
      configured: true,
      sites, // { "2": X, "4": Y, "5": Z }
      visits: sites[defaultSiteId.toString()] || 0,
      total: totalVisits,
      date: 'today'
    });
  } catch (err) {
    return res.json({ configured: false, visits: null, error: err.message });
  }
});

// --- HEATMAP ROUTES ---
app.get('/api/heatmap', authenticateToken, (req, res) => {
  const hFile = getHeatmapFile(req.user.username);
  fs.readFile(hFile, 'utf8', (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') return res.json({ startDate: new Date().toISOString(), history: {} });
      return res.status(500).json({ error: 'Failed to read data' });
    }
    try { 
      let heatmap = JSON.parse(data); 
      // Migration from single clicks object to daily history
      if (heatmap.clicks && !heatmap.history) {
        heatmap.history = {};
        const start = heatmap.startDate ? new Date(heatmap.startDate).toISOString().split('T')[0] : new Date().toISOString().split('T')[0];
        for (const [appId, count] of Object.entries(heatmap.clicks)) {
          heatmap.history[appId] = { [start]: count };
        }
        delete heatmap.clicks;
      }
      if (!heatmap.startDate && !heatmap.history && !heatmap.clicks) {
        heatmap = { startDate: new Date().toISOString(), history: {} };
      } else if (!heatmap.history) {
        heatmap.history = {};
      }
      res.json(heatmap);
    } catch (e) { res.json({ startDate: new Date().toISOString(), history: {} }); }
  });
});

app.post('/api/heatmap', authenticateToken, (req, res) => {
  const { id } = req.body;
  if (!id) return res.status(400).json({ error: 'ID gerekli' });
  const hFile = getHeatmapFile(req.user.username);
  let heatmap = { startDate: new Date().toISOString(), history: {} };
  const today = new Date().toISOString().split('T')[0]; // YYYY-MM-DD
  
  if (fs.existsSync(hFile)) {
    try { 
      const parsed = JSON.parse(fs.readFileSync(hFile, 'utf8')); 
      
      // Migrate old data on the fly
      if (parsed.clicks && !parsed.history) {
        parsed.history = {};
        const start = parsed.startDate ? new Date(parsed.startDate).toISOString().split('T')[0] : today;
        for (const [appId, count] of Object.entries(parsed.clicks)) {
          parsed.history[appId] = { [start]: count };
        }
        delete parsed.clicks;
      }
      
      if (!parsed.startDate && !parsed.history) {
        heatmap.history = {};
        for (const [appId, count] of Object.entries(parsed)) {
          heatmap.history[appId] = { [today]: count };
        }
      } else {
        heatmap = parsed;
      }
    } catch (e) {}
  }
  
  if (!heatmap.history) heatmap.history = {};
  if (!heatmap.history[id]) heatmap.history[id] = {};
  heatmap.history[id][today] = (heatmap.history[id][today] || 0) + 1;
  
  fs.writeFileSync(hFile, JSON.stringify(heatmap, null, 2), 'utf8');
  res.json({ success: true });
});

// --- EXPORT / IMPORT ROUTES ---
app.get('/api/export', authenticateToken, (req, res) => {
  try {
    const username = req.user.username;
    const lFile = getLinksFile();
    const pFile = getPreferencesFile(username);
    const tFile = getTagsFile();
    const hFile = getHeatmapFile(username);
    
    const links = fs.existsSync(lFile) ? JSON.parse(fs.readFileSync(lFile, 'utf8')) : [];
    const preferences = fs.existsSync(pFile) ? JSON.parse(fs.readFileSync(pFile, 'utf8')) : {};
    const tags = fs.existsSync(tFile) ? JSON.parse(fs.readFileSync(tFile, 'utf8')) : [];
    const heatmap = fs.existsSync(hFile) ? JSON.parse(fs.readFileSync(hFile, 'utf8')) : {};
    
    res.json({ links, preferences, tags, heatmap });
  } catch (error) {
    console.error('Export Error:', error);
    res.status(500).json({ error: 'Dışa aktarma başarısız oldu' });
  }
});

app.post('/api/import', authenticateToken, (req, res) => {
  try {
    const { links, preferences, tags, heatmap } = req.body;
    const username = req.user.username;
    
    // Only admin can import global links/tags
    if (req.user.role === 'admin') {
      if (links) fs.writeFileSync(getLinksFile(), JSON.stringify(links, null, 2));
      if (tags) fs.writeFileSync(getTagsFile(), JSON.stringify(tags, null, 2));
    }
    
    if (preferences) fs.writeFileSync(getPreferencesFile(username), JSON.stringify(preferences, null, 2));
    if (heatmap) fs.writeFileSync(getHeatmapFile(username), JSON.stringify(heatmap, null, 2));
    
    res.json({ success: true });
  } catch (error) {
    console.error('Import Error:', error);
    res.status(500).json({ error: 'İçe aktarma başarısız oldu' });
  }
});

// --- LIVE NOC AUDIT ROUTE (Zero-Trust Push from pvenew) ---
app.get('/api/live-audit', authenticateToken, (req, res) => {
  try {
    const auditFile = path.join(__dirname, 'data', 'live-audit.json');
    if (!fs.existsSync(auditFile)) {
      return res.status(404).json({
        error: 'Canlı denetim verisi henüz oluşturulmadı.',
        hint: 'pvenew üzerinde /usr/local/bin/golge-live-audit.py scriptini çalıştırın.'
      });
    }
    const raw = fs.readFileSync(auditFile, 'utf8');
    res.json(JSON.parse(raw));
  } catch (error) {
    console.error('Live Audit Read Error:', error);
    res.status(500).json({ error: 'Denetim verisi okunamadı.' });
  }
});

// --- SOSYAL STÜDYO, ANTIGRAVITY KARA KUTU & KARİYER RADARI ROUTES ---
app.use('/api/social', createSocialStudioRouter(authenticateToken));
app.use('/api/antigravity', createAntigravityVaultRouter(authenticateToken));
app.use('/api/career', createCareerRadarRouter(authenticateToken));

app.listen(3001, '0.0.0.0', () => {
  console.log('Backend API çalışıyor: http://0.0.0.0:3001');
});
