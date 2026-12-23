import { useState, useEffect, useCallback } from 'react';
import {
  Briefcase, RefreshCw, Globe, MapPin, ExternalLink, Sparkles,
  Copy, Check, Plus, Trash2, Search, Star
} from 'lucide-react';

const STATUS_META = {
  new: { label: 'Yeni', color: '#00e5c8', bg: 'rgba(0, 229, 200, 0.12)' },
  saved: { label: 'Kaydedildi', color: '#60a5fa', bg: 'rgba(96, 165, 250, 0.14)' },
  applied: { label: 'Başvuruldu', color: '#10b981', bg: 'rgba(16, 185, 129, 0.16)' },
  interview: { label: 'Mülakat', color: '#f59e0b', bg: 'rgba(245, 158, 11, 0.16)' },
  offer: { label: 'Teklif', color: '#a855f7', bg: 'rgba(168, 85, 247, 0.18)' },
  rejected: { label: 'Red', color: '#ef4444', bg: 'rgba(239, 68, 68, 0.14)' },
};

const getApiBase = () => {
  const { protocol, hostname } = window.location;
  return `${protocol}//${hostname}:3001`;
};

const REGION_LABELS = {
  all: 'Tümü',
  turkey: 'Türkiye',
  dach: 'Avrupa / DACH',
  global: 'Global Remote',
};

export default function CareerRadar() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);
  const [regionFilter, setRegionFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [tailoringId, setTailoringId] = useState(null);
  const [copiedId, setCopiedId] = useState(null);
  const [showManualForm, setShowManualForm] = useState(false);
  const [manualJob, setManualJob] = useState({
    title: '', company: '', location: 'İstanbul / Remote', region: 'turkey', source: 'Kariyer.net', url: '', summary: ''
  });
  const [toast, setToast] = useState('');

  const token = localStorage.getItem('golgeToken');
  const apiBase = getApiBase();

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  };

  const fetchOverview = useCallback(async () => {
    try {
      const res = await fetch(`${apiBase}/api/career/overview`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        setData(await res.json());
      }
    } catch (e) {
      console.error('Career overview fetch failed:', e);
    } finally {
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleScan = async () => {
    setScanning(true);
    try {
      const res = await fetch(`${apiBase}/api/career/scan`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });
      const json = await res.json();
      if (res.ok) {
        showToast(`Tarama tamamlandı: ${json.total_jobs} ilan (${json.summary?.new_added || 0} yeni).`);
        await fetchOverview();
      } else {
        showToast(json.error || 'Tarama hatası');
      }
    } catch {
      showToast('Tarama isteği başarısız.');
    } finally {
      setScanning(false);
    }
  };

  const handleStatusChange = async (id, status) => {
    try {
      const res = await fetch(`${apiBase}/api/career/jobs/${id}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ status })
      });
      if (res.ok) {
        await fetchOverview();
      }
    } catch {
      showToast('Durum güncellenemedi.');
    }
  };

  const handleDelete = async (id) => {
    try {
      const res = await fetch(`${apiBase}/api/career/jobs/${id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        await fetchOverview();
      }
    } catch {
      showToast('İlan silinemedi.');
    }
  };

  const handleTailor = async (id, lang) => {
    setTailoringId(`${id}-${lang}`);
    try {
      const res = await fetch(`${apiBase}/api/career/jobs/${id}/tailor`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ lang })
      });
      if (res.ok) {
        showToast(`${lang.toUpperCase()} ATS ön yazı ve ipuçları hazırlandı.`);
        await fetchOverview();
      }
    } catch {
      showToast('Ön yazı üretilemedi.');
    } finally {
      setTailoringId(null);
    }
  };

  const handleManualSubmit = async (e) => {
    e.preventDefault();
    if (!manualJob.title || !manualJob.company) return;
    try {
      const res = await fetch(`${apiBase}/api/career/jobs/manual`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(manualJob)
      });
      if (res.ok) {
        setManualJob({ title: '', company: '', location: 'İstanbul / Remote', region: 'turkey', source: 'Kariyer.net', url: '', summary: '' });
        setShowManualForm(false);
        showToast('İlan takip panosuna eklendi.');
        await fetchOverview();
      }
    } catch {
      showToast('Manuel ilan eklenemedi.');
    }
  };

  const copyText = (id, text) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const jobs = (data?.jobs || []).filter((j) => {
    if (regionFilter !== 'all' && j.region !== regionFilter) return false;
    if (statusFilter !== 'all' && j.status !== statusFilter) return false;
    if (searchTerm.trim()) {
      const q = searchTerm.toLowerCase();
      const hay = `${j.title} ${j.company} ${j.location} ${(j.matched_skills || []).join(' ')}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (loading) {
    return (
      <div className="font-mono" style={{ padding: '48px', textAlign: 'center', color: 'var(--neon-cyan)' }}>
        Kariyer & İş Radarı yükleniyor...
      </div>
    );
  }

  const stats = data?.stats || { total: 0, hot_matches: 0, applied: 0, interview: 0 };

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto', color: 'var(--text-primary, #e2e8f0)' }}>
      {/* Üst Başlık */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '24px' }}>
        <div>
          <h1 style={{ display: 'flex', alignItems: 'center', gap: '12px', margin: 0, fontSize: '1.6rem', color: 'var(--neon-cyan)' }}>
            <Briefcase size={28} /> Kariyer & İş Radarı
          </h1>
          <p style={{ margin: '6px 0 0', color: 'var(--text-muted)', fontSize: '0.9rem' }}>
            Global Remote + DACH (Avusturya/Almanya/İsviçre) + Türkiye (Kariyer.net, LinkedIn, Indeed) Otomatik İlan & ATS Paneli
          </p>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            onClick={() => setShowManualForm((v) => !v)}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 16px',
              borderRadius: '10px', border: '1px solid var(--border-cyan)',
              background: 'rgba(0, 229, 200, 0.1)', color: 'var(--neon-cyan)', cursor: 'pointer', fontWeight: 600
            }}
          >
            <Plus size={18} /> Manuel İlan Ekle (Kariyer.net)
          </button>

          <button
            onClick={handleScan}
            disabled={scanning}
            style={{
              display: 'flex', alignItems: 'center', gap: '8px', padding: '10px 18px',
              borderRadius: '10px', border: '1px solid var(--border-green)',
              background: scanning ? 'rgba(16,185,129,0.08)' : 'rgba(0, 255, 102, 0.16)',
              color: 'var(--neon-green)', cursor: scanning ? 'wait' : 'pointer', fontWeight: 700
            }}
          >
            <RefreshCw size={18} style={{ animation: scanning ? 'spin 1s linear infinite' : 'none' }} />
            {scanning ? 'Taranıyor...' : 'Şimdi Tara'}
          </button>
        </div>
      </div>

      {toast && (
        <div style={{
          marginBottom: '16px', padding: '12px 16px', borderRadius: '10px',
          background: 'rgba(0, 229, 200, 0.14)', border: '1px solid var(--border-cyan)', color: 'var(--neon-cyan)'
        }}>
          {toast}
        </div>
      )}

      {/* KPI Kartları */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '14px', marginBottom: '22px' }}>
        {[
          { label: 'Toplam İlan', value: stats.total, color: 'var(--neon-cyan)' },
          { label: 'Sıcak Eşleşme (3.8+)', value: stats.hot_matches, color: '#f59e0b' },
          { label: 'Başvurulan', value: stats.applied, color: 'var(--neon-green)' },
          { label: 'Mülakat / Teklif', value: stats.interview, color: '#a855f7' },
        ].map((k) => (
          <div key={k.label} style={{
            padding: '16px 20px', borderRadius: '14px',
            background: 'rgba(10, 20, 42, 0.8)', border: '1px solid rgba(255,255,255,0.08)'
          }}>
            <div style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>{k.label}</div>
            <div style={{ fontSize: '1.8rem', fontWeight: 800, color: k.color, marginTop: '4px' }}>{k.value}</div>
          </div>
        ))}
      </div>

      {/* Hızlı Portallar (Kariyer.net, LinkedIn TR, Karriere.at, Global) */}
      <div style={{
        padding: '16px', borderRadius: '14px', marginBottom: '22px',
        background: 'rgba(10, 20, 42, 0.72)', border: '1px solid rgba(0, 229, 200, 0.2)'
      }}>
        <div style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--neon-cyan)', marginBottom: '10px', display: 'flex', alignItems: 'center', gap: '8px' }}>
          <Globe size={16} /> Türkiye & DACH Hızlı Arama Portalları (Tek Tıkla Filtreli Aç)
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          {(data?.quick_portals || []).map((p) => (
            <a
              key={p.name}
              href={p.url}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '7px 12px',
                borderRadius: '8px', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                color: '#e2e8f0', textDecoration: 'none', fontSize: '0.82rem'
              }}
            >
              <span style={{ fontSize: '0.72rem', padding: '2px 6px', borderRadius: '5px', background: 'rgba(0,229,200,0.15)', color: 'var(--neon-cyan)' }}>
                {p.badge}
              </span>
              {p.name}
              <ExternalLink size={13} />
            </a>
          ))}
        </div>
      </div>

      {/* Manuel İlan Ekleme Formu */}
      {showManualForm && (
        <form onSubmit={handleManualSubmit} style={{
          padding: '18px', borderRadius: '14px', marginBottom: '22px',
          background: 'rgba(12, 24, 50, 0.92)', border: '1px solid var(--border-cyan)',
          display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '12px'
        }}>
          <input
            placeholder="Pozisyon Adı (ör. Kıdemli Ağ Güvenliği Mimarı)"
            value={manualJob.title}
            onChange={(e) => setManualJob({ ...manualJob, title: e.target.value })}
            required
            style={{ padding: '10px', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.12)', color: '#fff' }}
          />
          <input
            placeholder="Şirket Adı"
            value={manualJob.company}
            onChange={(e) => setManualJob({ ...manualJob, company: e.target.value })}
            required
            style={{ padding: '10px', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.12)', color: '#fff' }}
          />
          <input
            placeholder="Konum (ör. İstanbul / Uzaktan)"
            value={manualJob.location}
            onChange={(e) => setManualJob({ ...manualJob, location: e.target.value })}
            style={{ padding: '10px', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.12)', color: '#fff' }}
          />
          <select
            value={manualJob.region}
            onChange={(e) => setManualJob({ ...manualJob, region: e.target.value })}
            style={{ padding: '10px', borderRadius: '8px', background: '#0b152c', border: '1px solid rgba(255,255,255,0.12)', color: '#fff' }}
          >
            <option value="turkey">Türkiye</option>
            <option value="dach">Avrupa / DACH</option>
            <option value="global">Global Remote</option>
          </select>
          <input
            placeholder="Kaynak (Kariyer.net, LinkedIn...)"
            value={manualJob.source}
            onChange={(e) => setManualJob({ ...manualJob, source: e.target.value })}
            style={{ padding: '10px', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.12)', color: '#fff' }}
          />
          <input
            placeholder="İlan URL'si"
            value={manualJob.url}
            onChange={(e) => setManualJob({ ...manualJob, url: e.target.value })}
            style={{ padding: '10px', borderRadius: '8px', background: 'rgba(0,0,0,0.35)', border: '1px solid rgba(255,255,255,0.12)', color: '#fff' }}
          />
          <button
            type="submit"
            style={{
              padding: '10px 16px', borderRadius: '8px', border: '1px solid var(--border-green)',
              background: 'rgba(0,255,102,0.18)', color: 'var(--neon-green)', fontWeight: 700, cursor: 'pointer'
            }}
          >
            Kaydet & Takibe Al
          </button>
        </form>
      )}

      {/* Filtre Çubuğu */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginBottom: '18px' }}>
        {Object.entries(REGION_LABELS).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setRegionFilter(key)}
            style={{
              padding: '8px 14px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.85rem', fontWeight: 600,
              background: regionFilter === key ? 'rgba(0,229,200,0.18)' : 'rgba(255,255,255,0.04)',
              border: regionFilter === key ? '1px solid var(--border-cyan)' : '1px solid rgba(255,255,255,0.1)',
              color: regionFilter === key ? 'var(--neon-cyan)' : 'var(--text-muted)'
            }}
          >
            {label}
          </button>
        ))}

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          style={{ padding: '8px 12px', borderRadius: '8px', background: '#0b152c', border: '1px solid rgba(255,255,255,0.12)', color: '#e2e8f0' }}
        >
          <option value="all">Tüm Durumlar</option>
          {Object.entries(STATUS_META).map(([k, v]) => (
            <option key={k} value={k}>{v.label}</option>
          ))}
        </select>

        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginLeft: 'auto', background: 'rgba(0,0,0,0.3)', border: '1px solid rgba(255,255,255,0.1)', borderRadius: '8px', padding: '6px 12px' }}>
          <Search size={15} color="var(--text-muted)" />
          <input
            placeholder="İlan, şirket veya yetkinlik ara..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{ background: 'transparent', border: 'none', outline: 'none', color: '#fff', fontSize: '0.85rem', width: '210px' }}
          />
        </div>
      </div>

      {/* İlan Listesi */}
      {jobs.length === 0 ? (
        <div style={{
          padding: '48px', textAlign: 'center', borderRadius: '14px',
          background: 'rgba(10, 20, 42, 0.65)', border: '1px dashed rgba(255,255,255,0.15)', color: 'var(--text-muted)'
        }}>
          Henüz eşleşen ilan yok. Yukarıdan <strong>"Şimdi Tara"</strong> butonuna basarak Global + DACH + Türkiye ilanlarını çekebilirsin.
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
          {jobs.map((job) => {
            const st = STATUS_META[job.status] || STATUS_META.new;
            return (
              <div key={job.id} style={{
                padding: '18px 20px', borderRadius: '14px',
                background: 'rgba(10, 20, 42, 0.82)', border: '1px solid rgba(255,255,255,0.09)'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
                      <span style={{
                        display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '3px 9px', borderRadius: '6px',
                        background: job.score >= 3.8 ? 'rgba(245,158,11,0.18)' : 'rgba(0,229,200,0.12)',
                        color: job.score >= 3.8 ? '#fbbf24' : 'var(--neon-cyan)', fontWeight: 700, fontSize: '0.82rem'
                      }}>
                        <Star size={13} /> {job.score} / 5
                      </span>
                      <h3 style={{ margin: 0, fontSize: '1.1rem', color: '#f8fafc' }}>{job.title}</h3>
                      <span style={{ fontSize: '0.78rem', padding: '2px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.07)', color: '#cbd5e1' }}>
                        {job.source}
                      </span>
                    </div>
                    <div style={{ marginTop: '6px', fontSize: '0.88rem', color: 'var(--text-muted)', display: 'flex', gap: '14px', flexWrap: 'wrap' }}>
                      <strong style={{ color: '#cbd5e1' }}>{job.company}</strong>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                        <MapPin size={14} /> {job.location}
                      </span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <select
                      value={job.status || 'new'}
                      onChange={(e) => handleStatusChange(job.id, e.target.value)}
                      style={{
                        padding: '6px 10px', borderRadius: '8px', fontWeight: 600, fontSize: '0.82rem',
                        background: st.bg, color: st.color, border: `1px solid ${st.color}55`, cursor: 'pointer'
                      }}
                    >
                      {Object.entries(STATUS_META).map(([k, v]) => (
                        <option key={k} value={k} style={{ background: '#0b152c', color: '#fff' }}>{v.label}</option>
                      ))}
                    </select>

                    {job.url && (
                      <a
                        href={job.url}
                        target="_blank"
                        rel="noreferrer"
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 12px',
                          borderRadius: '8px', background: 'rgba(0,229,200,0.12)', border: '1px solid var(--border-cyan)',
                          color: 'var(--neon-cyan)', textDecoration: 'none', fontSize: '0.82rem', fontWeight: 600
                        }}
                      >
                        İlana Git <ExternalLink size={13} />
                      </a>
                    )}

                    <button
                      onClick={() => handleTailor(job.id, job.region === 'turkey' ? 'tr' : 'en')}
                      disabled={tailoringId === `${job.id}-tr` || tailoringId === `${job.id}-en`}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '6px 12px',
                        borderRadius: '8px', background: 'rgba(168,85,247,0.16)', border: '1px solid rgba(168,85,247,0.45)',
                        color: '#d8b4fe', cursor: 'pointer', fontSize: '0.82rem', fontWeight: 600
                      }}
                    >
                      <Sparkles size={13} />
                      {tailoringId?.startsWith(job.id) ? 'Hazırlanıyor...' : `ATS Ön Yazı (${job.region === 'turkey' ? 'TR' : 'EN'})`}
                    </button>

                    <button
                      onClick={() => handleDelete(job.id)}
                      title="Listeden Kaldır"
                      style={{
                        padding: '6px 8px', borderRadius: '8px', background: 'rgba(239,68,68,0.1)',
                        border: '1px solid rgba(239,68,68,0.3)', color: '#f87171', cursor: 'pointer'
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Eşleşen Yetkinlik Etiketleri */}
                {job.matched_skills?.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '10px' }}>
                    {job.matched_skills.map((sk) => (
                      <span key={sk} style={{
                        fontSize: '0.75rem', padding: '2px 8px', borderRadius: '999px',
                        background: 'rgba(16,185,129,0.12)', border: '1px solid rgba(16,185,129,0.3)', color: '#6ee7b7'
                      }}>
                        #{sk}
                      </span>
                    ))}
                  </div>
                )}

                {/* Üretilmiş ATS Ön Yazı & İpuçları */}
                {job.cover_letter && (
                  <div style={{
                    marginTop: '14px', padding: '14px', borderRadius: '10px',
                    background: 'rgba(0,0,0,0.32)', border: '1px solid rgba(168,85,247,0.3)'
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                      <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#d8b4fe' }}>Hazır Ön Yazı (Cover Letter)</span>
                      <button
                        onClick={() => copyText(job.id, job.cover_letter)}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: '5px', padding: '4px 10px',
                          borderRadius: '6px', background: 'rgba(255,255,255,0.08)', border: 'none', color: '#e2e8f0', cursor: 'pointer', fontSize: '0.78rem'
                        }}
                      >
                        {copiedId === job.id ? <><Check size={13} /> Kopyalandı</> : <><Copy size={13} /> Kopyala</>}
                      </button>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.88rem', lineHeight: 1.55, color: '#e2e8f0', whiteSpace: 'pre-wrap' }}>
                      {job.cover_letter}
                    </p>
                    {job.ats_tips?.length > 0 && (
                      <ul style={{ margin: '10px 0 0', paddingLeft: '18px', fontSize: '0.82rem', color: '#94a3b8' }}>
                        {job.ats_tips.map((tip, i) => <li key={i}>{tip}</li>)}
                      </ul>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
