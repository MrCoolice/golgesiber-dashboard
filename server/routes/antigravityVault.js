import express from 'express';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_DIR = path.resolve(__dirname, '..');
const VAULT_DIR = path.join(SERVER_DIR, 'vault');
const SNAPSHOTS_DIR = path.join(VAULT_DIR, 'snapshots');
const INDEX_FILE = path.join(VAULT_DIR, 'index.json');
const RESTORE_MD_FILE = path.join(VAULT_DIR, 'RESTORE_FOR_AGENT.md');

const SAFE_VER = /^v\d+$/;

const ensureVaultDirs = () => {
  if (!fs.existsSync(SNAPSHOTS_DIR)) fs.mkdirSync(SNAPSHOTS_DIR, { recursive: true });
};

const readIndex = () => {
  ensureVaultDirs();
  if (!fs.existsSync(INDEX_FILE)) {
    return {
      latest_version: null,
      last_sync_at: null,
      snapshots: [],
      inventory: null,
    };
  }
  return JSON.parse(fs.readFileSync(INDEX_FILE, 'utf8'));
};

const timingSafeMatch = (a, b) => {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

export function createAntigravityVaultRouter(authenticateToken) {
  const router = express.Router();

  // Middleware allowing either Admin JWT or dedicated X-Vault-Sync-Key header
  const authSyncOrAdmin = (req, res, next) => {
    const syncKey = process.env.VAULT_SYNC_KEY;
    const provided = req.headers['x-vault-sync-key'];
    if (syncKey && typeof provided === 'string' && timingSafeMatch(provided, syncKey)) {
      req.user = { username: 'blackbox-agent', role: 'admin' };
      return next();
    }
    return authenticateToken(req, res, () => {
      if (req.user?.role !== 'admin') {
        return res.status(403).json({ error: 'Kara Kutu senkronizasyonu için admin yetkisi gerekir.' });
      }
      next();
    });
  };

  // GET /api/antigravity/overview — Full Black Box status, 3 layers, last 7 snapshots, restore preview
  router.get('/overview', authenticateToken, (req, res) => {
    try {
      const idx = readIndex();
      const restoreMd = fs.existsSync(RESTORE_MD_FILE)
        ? fs.readFileSync(RESTORE_MD_FILE, 'utf8')
        : '# Henüz Kara Kutu senkronizasyonu yapılmadı.\nWindows PC üzerinde antigravity_blackbox_sync.py çalıştırın.';

      res.json({
        ...idx,
        restore_md_preview: restoreMd.slice(0, 4000),
      });
    } catch (error) {
      console.error('Vault Overview Error:', error);
      res.status(500).json({ error: 'Kara Kutu verisi okunamadı.' });
    }
  });

  // POST /api/antigravity/sync — Receive SHA-256 delta snapshot + AES-256 encrypted secrets + RESTORE_FOR_AGENT.md
  router.post('/sync', express.json({ limit: '25mb' }), authSyncOrAdmin, (req, res) => {
    try {
      ensureVaultDirs();
      const {
        bundle_sha256,
        changed_files_count = 0,
        inventory,
        restore_md,
        encrypted_secrets_b64,
        core_archive_b64,
      } = req.body || {};

      if (!bundle_sha256 || !inventory) {
        return res.status(400).json({ error: 'bundle_sha256 ve inventory alanları zorunludur.' });
      }

      const idx = readIndex();
      const prev = idx.snapshots[0];
      const nextNum = prev ? Number(prev.version.slice(1)) + 1 : 1;
      const version = `v${nextNum}`;
      const nowIso = new Date().toISOString();

      // Skip writing duplicate archives if SHA-256 is identical
      if (prev && prev.sha256 === bundle_sha256) {
        idx.last_sync_at = nowIso;
        idx.inventory = inventory;
        if (typeof restore_md === 'string' && restore_md.trim()) {
          fs.writeFileSync(RESTORE_MD_FILE, restore_md, 'utf8');
        }
        fs.writeFileSync(INDEX_FILE, JSON.stringify(idx, null, 2));
        return res.json({ success: true, unchanged: true, version: prev.version, sha256: bundle_sha256 });
      }

      const snapDir = path.join(SNAPSHOTS_DIR, version);
      fs.mkdirSync(snapDir, { recursive: true });
      fs.writeFileSync(path.join(snapDir, 'manifest.json'), JSON.stringify({ version, created_at: nowIso, sha256: bundle_sha256, inventory }, null, 2));

      if (typeof encrypted_secrets_b64 === 'string' && encrypted_secrets_b64.length > 0) {
        fs.writeFileSync(path.join(snapDir, 'secrets.vault.aes256'), Buffer.from(encrypted_secrets_b64, 'base64'));
      }
      if (typeof core_archive_b64 === 'string' && core_archive_b64.length > 0) {
        fs.writeFileSync(path.join(snapDir, 'antigravity_core.tar.gz'), Buffer.from(core_archive_b64, 'base64'));
      }
      if (typeof restore_md === 'string' && restore_md.trim()) {
        fs.writeFileSync(path.join(snapDir, 'RESTORE_FOR_AGENT.md'), restore_md, 'utf8');
        fs.writeFileSync(RESTORE_MD_FILE, restore_md, 'utf8');
      }

      const entry = {
        version,
        created_at: nowIso,
        sha256: bundle_sha256,
        changed_files_count,
        has_core_archive: Boolean(core_archive_b64),
        has_encrypted_secrets: Boolean(encrypted_secrets_b64),
      };

      idx.latest_version = version;
      idx.last_sync_at = nowIso;
      idx.inventory = inventory;
      idx.snapshots = [entry, ...idx.snapshots];

      // Retain last 7 snapshots cleanly
      while (idx.snapshots.length > 7) {
        const old = idx.snapshots.pop();
        const oldDir = path.join(SNAPSHOTS_DIR, old.version);
        if (fs.existsSync(oldDir)) fs.rmSync(oldDir, { recursive: true, force: true });
      }

      fs.writeFileSync(INDEX_FILE, JSON.stringify(idx, null, 2));
      res.json({ success: true, unchanged: false, version, sha256: bundle_sha256 });
    } catch (error) {
      console.error('Vault Sync Error:', error);
      res.status(500).json({ error: 'Kara Kutu senkronizasyonu başarısız.' });
    }
  });

  // POST /api/antigravity/install-secrets — Secure LAN bootstrap for autopilot secrets (VAULT_SYNC_KEY required)
  router.post('/install-secrets', express.json({ limit: '2mb' }), authSyncOrAdmin, (req, res) => {
    try {
      const ALLOWED = new Set([
        'instagram.env',
        'instagram_permanent_tokens.json',
        'autopilot.env',
        'client_secret.json',
        'token_upload_gecelore.json',
        'token_upload_golgesiber.json',
      ]);
      const files = req.body?.files;
      if (!files || typeof files !== 'object') {
        return res.status(400).json({ error: 'files objesi gerekli.' });
      }
      const secDir = path.join(SERVER_DIR, 'secrets');
      if (!fs.existsSync(secDir)) fs.mkdirSync(secDir, { recursive: true, mode: 0o700 });
      const written = [];
      for (const [name, content] of Object.entries(files)) {
        if (!ALLOWED.has(name) || typeof content !== 'string') continue;
        fs.writeFileSync(path.join(secDir, name), content, { encoding: 'utf8', mode: 0o600 });
        written.push(name);
      }
      res.json({ success: true, written });
    } catch (error) {
      console.error('Install Secrets Error:', error);
      res.status(500).json({ error: 'Gizli dosyalar yazılamadı.' });
    }
  });

  // GET /api/antigravity/restore-md — Download latest RESTORE_FOR_AGENT.md
  router.get('/restore-md', authenticateToken, (req, res) => {
    if (!fs.existsSync(RESTORE_MD_FILE)) {
      return res.status(404).json({ error: 'RESTORE_FOR_AGENT.md henüz oluşturulmadı.' });
    }
    res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="RESTORE_FOR_AGENT.md"');
    res.send(fs.readFileSync(RESTORE_MD_FILE, 'utf8'));
  });

  // GET /api/antigravity/snapshot/:version — Download core archive for a snapshot (Admin only)
  router.get('/snapshot/:version', authenticateToken, (req, res) => {
    if (req.user.role !== 'admin') return res.status(403).json({ error: 'Admin yetkisi gerekir.' });
    const { version } = req.params;
    if (!SAFE_VER.test(version)) return res.status(400).json({ error: 'Geçersiz sürüm.' });
    const file = req.query.type === 'secrets'
      ? path.join(SNAPSHOTS_DIR, version, 'secrets.vault.aes256')
      : path.join(SNAPSHOTS_DIR, version, 'antigravity_core.tar.gz');
    if (!fs.existsSync(file)) return res.status(404).json({ error: 'Snapshot dosyası bulunamadı.' });
    res.download(file);
  });

  return router;
}
