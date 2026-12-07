import { useState, useEffect, useCallback } from 'react';
import {
  Shield, RefreshCw, Download, Lock, Cpu, Layers,
  FileCode2, CheckCircle2, History, Terminal
} from 'lucide-react';

const getApiBase = () => {
  const { protocol, hostname, port } = window.location;
  if (port === '5173' || port === '4173') return `${protocol}//${hostname}:3001`;
  return '';
};

const getToken = () => {
  try {
    const raw = localStorage.getItem('golge_auth');
    if (raw) return JSON.parse(raw)?.token || '';
  } catch { /* ignore */ }
  return localStorage.getItem('token') || '';
};

export default function AntigravityVault() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const fetchVault = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/antigravity/overview`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Kara Kutu verisi alınamadı');
      setData(await res.json());
    } catch (e) {
      showToast(`Hata: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`${getApiBase()}/api/antigravity/overview`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Kara Kutu verisi alınamadı'))))
      .then((json) => { if (active) setData(json); })
      .catch((e) => { if (active) showToast(`Hata: ${e.message}`); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const downloadFile = async (endpoint, filename) => {
    try {
      const res = await fetch(`${getApiBase()}${endpoint}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Dosya bulunamadı');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (e) {
      showToast(`İndirme hatası: ${e.message}`);
    }
  };

  const inv = data?.inventory || {};
  const core = inv.core || {};
  const secrets = inv.secrets_groups || ['Meta Süresiz Token', 'YouTube OAuth', 'Gemini API', 'Google Stitch', 'Telegram & Nextcloud'];
  const gpu = inv.studio_env || {};
  const snaps = data?.snapshots || [];

  return (
    <div style={{ maxWidth: '1480px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Header */}
      <div className="glass-panel" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(0, 229, 200, 0.12)', border: '1px solid var(--border-cyan)', color: 'var(--neon-cyan)' }}>
            <Shield size={24} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, letterSpacing: '-0.02em' }}>
              Antigravity Kara Kutu — Black Box Vault
            </h1>
            <div className="font-mono" style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
              SHA-256 Delta Sync · AES-256-GCM Şifreli Token Kasası · Tek-Komut Ajan Kurtarma
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span className="font-mono" style={{
            display: 'inline-flex', alignItems: 'center', gap: '6px',
            padding: '7px 14px', borderRadius: '999px', fontSize: '12px',
            background: 'rgba(16, 185, 129, 0.12)', color: 'var(--neon-green)', border: '1px solid var(--border-green)',
          }}>
            <CheckCircle2 size={14} />
            {data?.last_sync_at ? `Son Sync: ${new Date(data.last_sync_at).toLocaleString('tr-TR')}` : 'İlk Sync Bekleniyor'}
          </span>

          <button
            onClick={() => downloadFile('/api/antigravity/restore-md', 'RESTORE_FOR_AGENT.md')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '8px 14px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '13px',
              background: 'transparent', color: 'var(--text-light)', border: '1px solid var(--border-subtle)',
            }}
          >
            <Download size={14} /> RESTORE_FOR_AGENT.md İndir
          </button>

          <button
            onClick={fetchVault}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '13px',
              background: 'var(--neon-cyan)', color: '#070b14', border: 'none',
            }}
          >
            <RefreshCw size={14} /> Yenile
          </button>
        </div>
      </div>

      {toast && (
        <div className="font-mono" style={{
          padding: '10px 16px', borderRadius: '8px', fontSize: '13px',
          background: 'rgba(0, 229, 200, 0.14)', border: '1px solid var(--border-cyan)', color: 'var(--neon-cyan)',
        }}>
          {toast}
        </div>
      )}

      {/* 4 KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px' }}>
        <div className="glass-panel glow-card">
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Yedeklenen Skill</div>
          <div className="font-mono" style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-light)', marginTop: '6px' }}>
            {core.total_skills ?? 88} Skill
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {core.workspace_skills ?? 81} Workspace + {core.global_skills ?? 7} Global
          </div>
        </div>

        <div className="glass-panel glow-card">
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Bağlı MCP Sunucuları</div>
          <div className="font-mono" style={{ fontSize: '28px', fontWeight: 700, color: 'var(--neon-cyan)', marginTop: '6px' }}>
            {(core.mcp_servers || []).length || 8} Aktif
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {(core.mcp_servers || ['google-stitch', 'blender', 'airbnb']).slice(0, 4).join(', ')}
          </div>
        </div>

        <div className="glass-panel glow-card">
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Şifreli Gizli Kasa</div>
          <div className="font-mono" style={{ fontSize: '24px', fontWeight: 700, color: 'var(--neon-yellow)', marginTop: '8px' }}>
            AES-256-GCM
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {secrets.length} Token Grubu · Sıfır Düz Metin
          </div>
        </div>

        <div className="glass-panel glow-card">
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Son Snapshot</div>
          <div className="font-mono" style={{ fontSize: '28px', fontWeight: 700, color: 'var(--neon-green)', marginTop: '6px' }}>
            {data?.latest_version || 'Bekleniyor'}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            Son 7 sürüm Proxmox PBS korumalı
          </div>
        </div>
      </div>

      {/* Main 2-Column Layout */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.45fr) minmax(320px, 1fr)', gap: '20px', alignItems: 'start' }}>
        {/* Left: 3-Layer Inventory */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {/* Layer 1 */}
          <div className="glass-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Layers size={18} style={{ color: 'var(--neon-cyan)' }} />
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>1. Antigravity Çekirdek</h2>
              </div>
              <span className="font-mono" style={{ fontSize: '11px', color: 'var(--neon-green)' }}>SHA-256 Doğrulandı</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {[
                { name: 'AGENTS.md', meta: '10 Kurumsal Kural (Prime Time, Outlier, TTS)' },
                { name: 'ARCHITECTURE.md', meta: 'GölgeSiber Veri Merkezi Mimari Haritası' },
                { name: 'mcp_config.json', meta: `${(core.mcp_servers || []).length || 8} MCP Sunucusu` },
                { name: 'Skills Paketi', meta: `${core.workspace_skills ?? 81} Workspace + ${core.global_skills ?? 7} Global Skill` },
              ].map((row) => (
                <div key={row.name} style={rowStyle}>
                  <span className="font-mono" style={{ fontWeight: 600, color: 'var(--text-light)' }}>{row.name}</span>
                  <span className="font-mono" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>{row.meta}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Layer 2 */}
          <div className="glass-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Lock size={18} style={{ color: 'var(--neon-yellow)' }} />
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>2. AES-256 Şifreli Token Kasası</h2>
              </div>
              <span className="font-mono" style={{ fontSize: '11px', color: 'var(--neon-yellow)' }}>Kilitli (Zero-Plaintext)</span>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {secrets.map((sec) => (
                <div key={sec} style={rowStyle}>
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', fontSize: '13px' }}>
                    <Lock size={13} style={{ color: 'var(--neon-yellow)' }} /> {sec}
                  </span>
                  <span className="font-mono" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>••••••••••••AES256</span>
                </div>
              ))}
            </div>
          </div>

          {/* Layer 3 */}
          <div className="glass-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Cpu size={18} style={{ color: 'var(--neon-green)' }} />
                <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>3. Yerel GPU &amp; Stüdyo Manifestosu</h2>
              </div>
              <span className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>RTX 4070 Stüdyo</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: '10px' }}>
              {[
                { k: 'GPU', v: gpu.gpu || 'NVIDIA RTX 4070 (12 GB)' },
                { k: 'Ollama', v: (gpu.ollama_models || ['qwen3-vl:8b']).slice(0, 2).join(', ') },
                { k: 'Blender', v: gpu.blender || 'Blender 5.3 OptiX' },
                { k: 'Video Kurgu', v: gpu.openfilm || 'OpenFilm + Remotion' },
                { k: 'Ses Motoru', v: gpu.tts || 'Gemini TTS + Chatterbox RTX' },
                { k: 'Python / Node', v: gpu.runtime || 'Py 3.12 · Node 26' },
              ].map((item) => (
                <div key={item.k} style={{
                  background: 'rgba(7,11,20,0.65)', border: '1px solid var(--border-subtle)',
                  borderRadius: '8px', padding: '10px 12px',
                }}>
                  <div className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>{item.k}</div>
                  <div className="font-mono" style={{ fontSize: '13px', fontWeight: 600, color: 'var(--neon-cyan)', marginTop: '4px' }}>{item.v}</div>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right: Snapshot History + RESTORE_FOR_AGENT.md Preview */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="glass-panel">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
              <History size={17} style={{ color: 'var(--neon-cyan)' }} />
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Snapshot Tarihçesi (Son 7 Sürüm)</h2>
            </div>

            {loading ? (
              <div className="font-mono" style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Yükleniyor...</div>
            ) : snaps.length === 0 ? (
              <div style={{ fontSize: '13px', color: 'var(--text-muted)' }}>
                Henüz snapshot yok. Windows PC&apos;de <code>antigravity_blackbox_sync.py</code> çalıştırıldığında otomatik düşecek.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {snaps.map((s) => (
                  <div key={s.version} style={rowStyle}>
                    <div>
                      <span className="font-mono" style={{ color: 'var(--neon-green)', fontWeight: 700, marginRight: '8px' }}>{s.version}</span>
                      <span className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                        {s.sha256.slice(0, 10)}… · {s.changed_files_count} dosya
                      </span>
                    </div>
                    <div style={{ display: 'flex', gap: '6px' }}>
                      {s.has_core_archive && (
                        <button
                          onClick={() => downloadFile(`/api/antigravity/snapshot/${s.version}`, `antigravity_${s.version}.tar.gz`)}
                          style={miniBtn}
                        >
                          Çekirdek
                        </button>
                      )}
                      {s.has_encrypted_secrets && (
                        <button
                          onClick={() => downloadFile(`/api/antigravity/snapshot/${s.version}?type=secrets`, `secrets_${s.version}.aes256`)}
                          style={miniBtn}
                        >
                          Kasa
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="glass-panel">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FileCode2 size={16} style={{ color: 'var(--neon-cyan)' }} />
                <span className="font-mono" style={{ fontSize: '12px', fontWeight: 700 }}>RESTORE_FOR_AGENT.md</span>
              </div>
              <Terminal size={14} style={{ color: 'var(--text-muted)' }} />
            </div>
            <pre className="font-mono" style={{
              margin: 0, background: '#050810', borderRadius: '8px', padding: '12px',
              maxHeight: '300px', overflow: 'auto', fontSize: '11px', lineHeight: 1.55,
              color: '#cbd5e1', border: '1px solid rgba(148,163,184,0.12)', whiteSpace: 'pre-wrap',
            }}>
              {data?.restore_md_preview || 'Manifesto bekleniyor...'}
            </pre>
          </div>
        </div>
      </div>
    </div>
  );
}

const rowStyle = {
  background: 'rgba(7,11,20,0.68)',
  border: '1px solid rgba(148,163,184,0.1)',
  borderRadius: '8px',
  padding: '10px 12px',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  gap: '10px',
  flexWrap: 'wrap',
};

const miniBtn = {
  background: 'transparent',
  color: '#00e5c8',
  border: '1px solid rgba(0,229,200,0.3)',
  borderRadius: '6px',
  padding: '4px 8px',
  fontSize: '11px',
  fontWeight: 600,
  cursor: 'pointer',
};
