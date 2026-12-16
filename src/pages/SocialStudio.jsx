import { useState, useEffect, useCallback } from 'react';
import {
  Clapperboard, RefreshCw, Play, Download, Trash2, CheckCircle2,
  PauseCircle, Send, Radio, Terminal, ExternalLink, X, Clock,
  Trophy, Flame, ShieldCheck, AlertTriangle, Tv, FileBarChart2, Bell, Copy, Plus, CheckSquare, Square,
  Calendar, CalendarDays, List, ChevronLeft, ChevronRight
} from 'lucide-react';

const getApiBase = () => {
  const { protocol, hostname } = window.location;
  return `${protocol}//${hostname}:3001`;
};

const getToken = () => {
  try {
    const raw = localStorage.getItem('golge_auth');
    if (raw) return JSON.parse(raw)?.token || '';
  } catch { /* ignore */ }
  return localStorage.getItem('token') || '';
};

const CHANNEL_COLORS = {
  golgesiber: '#00e5c8',
  gecelore: '#a78bfa',
  dalamanairportsuites: '#f59e0b',
};

const TR_DAYS = ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'];
const TR_MONTHS = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

const getFormatMeta = (item) => {
  const plat = String(item.platform || item.format || '').toLowerCase();
  const folder = String(item.folder || '').toLowerCase();
  if (plat.includes('carousel')) return { tag: 'Carousel + FB', icon: '🗂️', color: '#fbbf24' };
  if (plat.includes('story') && !plat.includes('reels')) return { tag: 'IG Story', icon: '✨', color: '#c084fc' };
  if (folder.includes('yt-uzun') || plat === 'youtube' || plat.includes('long')) return { tag: 'YT Uzun 16:9', icon: '▶', color: '#f43f5e' };
  if (plat.includes('youtube') || folder.includes('yt-short')) return { tag: 'YT + IG + FB', icon: '⚡', color: '#38bdf8' };
  return { tag: 'IG Reels + FB', icon: '📸', color: '#f472b6' };
};

const parseDateKey = (pubStr) => {
  const m = String(pubStr || '').match(/^(\d{4}-\d{2}-\d{2})/);
  return m ? m[1] : '';
};

const parseTimeStr = (pubStr) => {
  const m = String(pubStr || '').match(/(\d{2}:\d{2})/);
  return m ? m[1] : '';
};

export default function SocialStudio() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState('queued');
  const [channelFilter, setChannelFilter] = useState('all');
  const [viewMode, setViewMode] = useState('calendar'); // 'calendar' | 'week' | 'list'
  const [calDate, setCalDate] = useState(() => new Date());
  const [selectedItem, setSelectedItem] = useState(null);
  const [previewItem, setPreviewItem] = useState(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [toast, setToast] = useState('');
  const [remTitle, setRemTitle] = useState('');
  const [remAt, setRemAt] = useState('');
  const [remNote, setRemNote] = useState('');

  const showToast = (msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  };

  const fetchOverview = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    try {
      const res = await fetch(`${getApiBase()}/api/social/overview`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) throw new Error('Veri alınamadı');
      setData(await res.json());
    } catch (e) {
      showToast(`Hata: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    fetch(`${getApiBase()}/api/social/overview`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Veri alınamadı'))))
      .then((json) => { if (active) setData(json); })
      .catch((e) => { if (active) showToast(`Hata: ${e.message}`); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const runAction = async (action, item) => {
    if (action === 'delete' && !window.confirm(`${item.folder} sunucudan kalıcı olarak silinsin mi?`)) return;
    if (action === 'publish_now' && !window.confirm(`${item.title || item.folder} hemen Instagram'da yayınlansın mı?`)) return;
    try {
      const res = await fetch(`${getApiBase()}/api/social/action`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ action, folder: item.folder, scope: item.scope || 'queue' }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'İşlem başarısız');
      showToast(json.message || 'İşlem tamamlandı.');
      fetchOverview();
    } catch (e) {
      showToast(`Hata: ${e.message}`);
    }
  };

  const triggerAutopilot = async (mode = 'dispatch') => {
    try {
      const res = await fetch(`${getApiBase()}/api/social/run-autopilot`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ mode }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error || 'Tetiklenemedi');
      showToast(json.message);
      setTimeout(fetchOverview, 3500);
    } catch (e) {
      showToast(`Hata: ${e.message}`);
    }
  };

  const openMedia = async (item, download = false) => {
    const file = item.files?.video || 'video.mp4';
    const url = `${getApiBase()}/api/social/media/${item.scope || 'queue'}/${encodeURIComponent(item.folder)}/${encodeURIComponent(file)}${download ? '?download=1' : ''}`;
    try {
      const res = await fetch(url, { headers: { Authorization: `Bearer ${getToken()}` } });
      if (!res.ok) throw new Error('Video indirilemedi');
      const blob = await res.blob();
      const objUrl = URL.createObjectURL(blob);
      if (download) {
        const a = document.createElement('a');
        a.href = objUrl;
        a.download = `${item.folder}.mp4`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
      } else {
        setPreviewItem(item);
        setPreviewUrl(objUrl);
      }
    } catch (e) {
      showToast(`Medya hatası: ${e.message}`);
    }
  };

  const closePreview = () => {
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    setPreviewUrl('');
    setPreviewItem(null);
  };

  const toggleReminder = async (item) => {
    try {
      const res = await fetch(`${getApiBase()}/api/social/reminders/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ done: !item.done }),
      });
      if (!res.ok) throw new Error('Güncellenemedi');
      fetchOverview();
    } catch (e) {
      showToast(`Hata: ${e.message}`);
    }
  };

  const addReminder = async (e) => {
    e.preventDefault();
    if (!remTitle.trim()) return;
    try {
      const res = await fetch(`${getApiBase()}/api/social/reminders`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ title: remTitle, remind_at: remAt, copy_text: remNote }),
      });
      if (!res.ok) throw new Error('Eklenemedi');
      setRemTitle('');
      setRemAt('');
      setRemNote('');
      showToast('Hatırlatıcı eklendi (vakti gelince Telegram @d8el_bot uyaracak).');
      fetchOverview();
    } catch (e) {
      showToast(`Hata: ${e.message}`);
    }
  };

  const deleteReminder = async (id) => {
    try {
      await fetch(`${getApiBase()}/api/social/reminders/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      fetchOverview();
    } catch { /* ignore */ }
  };

  const copyText = (txt) => {
    navigator.clipboard?.writeText(txt);
    showToast('Panoya kopyalandı!');
  };

  const rawList = tab === 'published'
    ? (data?.published || [])
    : tab === 'pending'
      ? (data?.queued || []).filter((x) => x.status === 'pending_approval')
      : (data?.queued || []);

  const items = channelFilter === 'all'
    ? rawList
    : rawList.filter((x) => (x.channel || '').toLowerCase() === channelFilter);

  const igStats = data?.analytics?.instagram || {};
  const ytStats = data?.analytics?.youtube || {};
  const abWinners = data?.analytics?.ab_winners || {};
  const radar = data?.analytics?.shorts_to_long_radar || [];
  const reminders = data?.reminders || [];
  const health = data?.health || { overall: 'unknown', checks: [], overdue: [] };
  const totalYtSubs = Object.values(ytStats).reduce((acc, x) => acc + (x?.subscribers || 0), 0);
  const totalYtViews = Object.values(ytStats).reduce((acc, x) => acc + (x?.total_views || 0), 0);

  return (
    <div style={{ maxWidth: '1480px', margin: '0 auto', display: 'flex', flexDirection: 'column', gap: '20px' }}>
      {/* Top Header */}
      <div className="glass-panel" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: '16px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
          <div style={{ padding: '10px', borderRadius: '10px', background: 'rgba(0, 229, 200, 0.12)', border: '1px solid var(--border-cyan)', color: 'var(--neon-cyan)' }}>
            <Clapperboard size={24} />
          </div>
          <div>
            <h1 style={{ margin: 0, fontSize: '22px', fontWeight: 700, letterSpacing: '-0.02em' }}>
              Sosyal Stüdyo — 7/24 Otopilot &amp; 5-Kanal Analitik
            </h1>
            <div className="font-mono" style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '2px' }}>
              Nextcloud WebDAV Kuyruğu · Meta Graph API v27 · YouTube Data API v3 · Telegram @d8el_bot
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span className="font-mono" style={{
            display: 'inline-flex', alignItems: 'center', gap: '8px',
            padding: '7px 14px', borderRadius: '999px', fontSize: '12px',
            background: 'rgba(16, 185, 129, 0.12)', color: 'var(--neon-green)', border: '1px solid var(--border-green)',
          }}>
            <Radio size={14} className="animate-pulse" />
            Proxmox LXC Otopilot: {data?.configured ? 'Aktif (5 dk)' : 'Secrets Bekleniyor'}
          </span>

          <button
            onClick={() => triggerAutopilot('weekly-briefing')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '8px 14px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '13px',
              background: 'transparent', color: 'var(--neon-yellow)', border: '1px solid rgba(245, 158, 11, 0.35)',
            }}
            title="5-Kanal Haftalık Karneyi Telegram @d8el_bot'a Gönder"
          >
            <FileBarChart2 size={14} /> Haftalık Karne
          </button>

          <button
            onClick={() => triggerAutopilot('dispatch')}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '8px 14px', borderRadius: '8px', cursor: 'pointer', fontWeight: 600, fontSize: '13px',
              background: 'transparent', color: 'var(--text-light)', border: '1px solid var(--border-subtle)',
            }}
          >
            <Send size={14} /> Şimdi Kontrol Et
          </button>

          <button
            onClick={fetchOverview}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '8px 16px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '13px',
              background: 'var(--neon-cyan)', color: '#070b14', border: 'none',
            }}
          >
            <RefreshCw size={14} /> Kuyruğu Yenile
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
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Aktif Kuyruk</div>
          <div className="font-mono" style={{ fontSize: '28px', fontWeight: 700, color: 'var(--neon-cyan)', marginTop: '6px' }}>
            {(data?.counts?.queued || 0) + (data?.counts?.pending_approval || 0)} Paket
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {data?.counts?.pending_approval || 0} Onay Bekliyor · {data?.counts?.queued || 0} Zamanlandı
          </div>
        </div>

        <div className="glass-panel glow-card">
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Arşiv / Yayında</div>
          <div className="font-mono" style={{ fontSize: '28px', fontWeight: 700, color: 'var(--neon-green)', marginTop: '6px' }}>
            {data?.counts?.published || 0} Yayın
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            _YAYINLANDI kasasında saklanıyor
          </div>
        </div>

        <div className="glass-panel glow-card">
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Instagram Takipçi (3 Hesap)</div>
          <div className="font-mono" style={{ fontSize: '28px', fontWeight: 700, color: 'var(--text-light)', marginTop: '6px' }}>
            {Object.values(igStats).reduce((acc, x) => acc + (x?.followers || 0), 0)}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            @golgesiber · @gecelore · @dalamanairportsuites
          </div>
        </div>

        <div className="glass-panel glow-card">
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>YouTube (2 Kanal)</div>
          <div className="font-mono" style={{ fontSize: '28px', fontWeight: 700, color: '#f43f5e', marginTop: '6px' }}>
            {totalYtSubs} Abone
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '4px' }}>
            {totalYtViews.toLocaleString('tr-TR')} toplam izlenme · @gecelore &amp; @golgesiber
          </div>
        </div>

        <div className="glass-panel glow-card">
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Token &amp; Sağlık Bekçisi</div>
          <div className="font-mono" style={{
            fontSize: '20px', fontWeight: 700, marginTop: '10px', display: 'flex', alignItems: 'center', gap: '8px',
            color: health.overall === 'ok' ? 'var(--neon-green)' : health.overall === 'critical' ? 'var(--neon-red)' : 'var(--neon-yellow)',
          }}>
            {health.overall === 'ok' ? <ShieldCheck size={20} /> : <AlertTriangle size={20} />}
            {health.overall === 'ok' ? 'TÜMÜ SAĞLIKLI' : health.overall === 'critical' ? 'KRİTİK UYARI' : 'KONTROL BEKLİYOR'}
          </div>
          <div style={{ fontSize: '12px', color: 'var(--text-muted)', marginTop: '6px' }}>
            {(health.checks || []).filter((c) => c.status === 'ok').length}/{(health.checks || []).length || 6} servis aktif · UTC+3 Kilitli
          </div>
        </div>
      </div>

      {/* Main 2-Column Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.85fr) minmax(300px, 1fr)', gap: '20px', alignItems: 'start' }}>
        {/* Left: Queue & Media Vault */}
        <div className="glass-panel" style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
            <div>
              <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 700 }}>Yayın Kuyruğu &amp; Medya Kasası</h2>
              <div style={{ fontSize: '12px', color: 'var(--text-muted)' }}>Önizle, indir, onayla veya sunucudan temizle</div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {[
                { id: 'queued', label: `Kuyrukta (${data?.counts?.queued || 0})` },
                { id: 'pending', label: `Onay Bekliyor (${data?.counts?.pending_approval || 0})` },
                { id: 'published', label: `Yayında (${data?.counts?.published || 0})` },
              ].map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className="font-mono"
                  style={{
                    padding: '6px 12px', borderRadius: '8px', fontSize: '12px', cursor: 'pointer',
                    background: tab === t.id ? 'rgba(0, 229, 200, 0.16)' : 'rgba(7, 11, 20, 0.6)',
                    color: tab === t.id ? 'var(--neon-cyan)' : 'var(--text-muted)',
                    border: `1px solid ${tab === t.id ? 'var(--border-cyan)' : 'var(--border-subtle)'}`,
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          {/* Channel Filter Pills + View Switcher */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
              {['all', 'golgesiber', 'gecelore', 'dalamanairportsuites'].map((ch) => {
                const dotColor = CHANNEL_COLORS[ch];
                return (
                  <button
                    key={ch}
                    onClick={() => setChannelFilter(ch)}
                    className="font-mono"
                    style={{
                      padding: '5px 11px', borderRadius: '999px', fontSize: '11px', cursor: 'pointer',
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      background: channelFilter === ch ? 'rgba(255,255,255,0.14)' : 'transparent',
                      color: channelFilter === ch ? '#fff' : 'var(--text-muted)',
                      border: `1px solid ${channelFilter === ch ? (dotColor || 'rgba(255,255,255,0.35)') : 'var(--border-subtle)'}`,
                    }}
                  >
                    {dotColor && <span style={{ width: '7px', height: '7px', borderRadius: '50%', background: dotColor }} />}
                    {ch === 'all' ? 'Tüm Kanallar' : `@${ch}`}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: '4px', background: 'rgba(7, 11, 20, 0.7)', padding: '3px', borderRadius: '8px', border: '1px solid var(--border-subtle)' }}>
              {[
                { id: 'calendar', label: 'Takvim', Icon: Calendar },
                { id: 'week', label: '7 Gün', Icon: CalendarDays },
                { id: 'list', label: 'Liste', Icon: List },
              ].map(({ id, label, Icon }) => (
                <button
                  key={id}
                  onClick={() => setViewMode(id)}
                  className="font-mono"
                  style={{
                    padding: '5px 10px', borderRadius: '6px', fontSize: '11px', cursor: 'pointer',
                    display: 'inline-flex', alignItems: 'center', gap: '5px', border: 'none',
                    background: viewMode === id ? 'rgba(0, 229, 200, 0.2)' : 'transparent',
                    color: viewMode === id ? 'var(--neon-cyan)' : 'var(--text-muted)',
                    fontWeight: viewMode === id ? 700 : 400,
                  }}
                >
                  <Icon size={13} /> {label}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="font-mono" style={{ padding: '32px', textAlign: 'center', color: 'var(--neon-cyan)' }}>
              Nextcloud WebDAV kuyruğu taranıyor...
            </div>
          ) : items.length === 0 ? (
            <div style={{ padding: '32px', textAlign: 'center', color: 'var(--text-muted)', fontSize: '14px' }}>
              Bu sekmede paket bulunmuyor.
            </div>
          ) : (viewMode === 'calendar' || viewMode === 'week') ? (
            (() => {
              const byDate = {};
              items.forEach((it) => {
                const k = parseDateKey(it.publish_at);
                if (!k) return;
                if (!byDate[k]) byDate[k] = [];
                byDate[k].push(it);
              });
              Object.values(byDate).forEach((arr) => arr.sort((a, b) => String(a.publish_at).localeCompare(String(b.publish_at))));

              const today = new Date();
              const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

              let cells = [];
              let headerLabel = '';
              if (viewMode === 'week') {
                const start = new Date(calDate);
                const dow = (start.getDay() + 6) % 7;
                start.setDate(start.getDate() - dow);
                const end = new Date(start);
                end.setDate(start.getDate() + 6);
                headerLabel = `${start.getDate()} ${TR_MONTHS[start.getMonth()]} – ${end.getDate()} ${TR_MONTHS[end.getMonth()]} ${end.getFullYear()}`;
                for (let i = 0; i < 7; i++) {
                  const d = new Date(start);
                  d.setDate(start.getDate() + i);
                  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                  cells.push({ date: d, key, inMonth: true });
                }
              } else {
                const y = calDate.getFullYear();
                const m = calDate.getMonth();
                headerLabel = `${TR_MONTHS[m]} ${y}`;
                const first = new Date(y, m, 1);
                const startOffset = (first.getDay() + 6) % 7;
                const daysInMonth = new Date(y, m + 1, 0).getDate();
                const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
                for (let i = 0; i < totalCells; i++) {
                  const d = new Date(y, m, 1 - startOffset + i);
                  const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                  cells.push({ date: d, key, inMonth: d.getMonth() === m });
                }
              }

              const shiftPeriod = (dir) => {
                const next = new Date(calDate);
                if (viewMode === 'week') next.setDate(next.getDate() + dir * 7);
                else next.setMonth(next.getMonth() + dir);
                setCalDate(next);
              };

              return (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button onClick={() => shiftPeriod(-1)} style={{ padding: '5px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-subtle)', color: '#fff', cursor: 'pointer' }}>
                        <ChevronLeft size={14} />
                      </button>
                      <span className="font-mono" style={{ fontSize: '13px', fontWeight: 700, minWidth: '150px', textAlign: 'center' }}>{headerLabel}</span>
                      <button onClick={() => shiftPeriod(1)} style={{ padding: '5px 8px', borderRadius: '6px', background: 'rgba(255,255,255,0.06)', border: '1px solid var(--border-subtle)', color: '#fff', cursor: 'pointer' }}>
                        <ChevronRight size={14} />
                      </button>
                      <button onClick={() => setCalDate(new Date())} className="font-mono" style={{ padding: '4px 9px', borderRadius: '6px', fontSize: '11px', background: 'transparent', border: '1px solid var(--border-subtle)', color: 'var(--text-muted)', cursor: 'pointer' }}>
                        Bugün
                      </button>
                    </div>
                    <div className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      Karta tıkla → Önizle / Yayınla / YT Studio
                    </div>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', gap: '6px' }}>
                    {TR_DAYS.map((dn) => (
                      <div key={dn} className="font-mono" style={{ textAlign: 'center', fontSize: '11px', color: 'var(--text-muted)', padding: '4px 0', fontWeight: 600 }}>
                        {dn}
                      </div>
                    ))}
                    {cells.map((cell) => {
                      const dayItems = byDate[cell.key] || [];
                      const isToday = cell.key === todayKey;
                      return (
                        <div
                          key={cell.key}
                          style={{
                            minHeight: viewMode === 'week' ? '180px' : '110px',
                            padding: '6px',
                            borderRadius: '8px',
                            background: isToday ? 'rgba(0, 229, 200, 0.08)' : cell.inMonth ? 'rgba(7, 11, 20, 0.72)' : 'rgba(7, 11, 20, 0.3)',
                            border: `1px solid ${isToday ? 'var(--neon-cyan)' : 'var(--border-subtle)'}`,
                            opacity: cell.inMonth ? 1 : 0.45,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: '5px',
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <span className="font-mono" style={{ fontSize: '11px', fontWeight: isToday ? 800 : 600, color: isToday ? 'var(--neon-cyan)' : 'var(--text-muted)' }}>
                              {cell.date.getDate()}
                            </span>
                            {dayItems.length > 0 && (
                              <span className="font-mono" style={{ fontSize: '10px', color: 'var(--text-muted)' }}>{dayItems.length}</span>
                            )}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: '4px' }}>
                            {dayItems.map((it) => {
                              const cColor = CHANNEL_COLORS[(it.channel || '').toLowerCase()] || '#00e5c8';
                              const fm = getFormatMeta(it);
                              return (
                                <button
                                  key={it.folder}
                                  onClick={() => setSelectedItem(it)}
                                  title={`${it.publish_at} | @${it.channel} | ${it.title || it.folder}`}
                                  style={{
                                    textAlign: 'left',
                                    padding: '4px 6px',
                                    borderRadius: '6px',
                                    border: '1px solid rgba(255,255,255,0.08)',
                                    borderLeft: `3px solid ${cColor}`,
                                    background: 'rgba(15, 23, 42, 0.9)',
                                    color: '#f8fafc',
                                    cursor: 'pointer',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    gap: '2px',
                                  }}
                                >
                                  <div className="font-mono" style={{ fontSize: '10px', display: 'flex', justifyContent: 'space-between', gap: '4px', color: fm.color }}>
                                    <span>{fm.icon} {parseTimeStr(it.publish_at)}</span>
                                    <span style={{ color: cColor }}>@{String(it.channel || '').slice(0, 6)}</span>
                                  </div>
                                  <div style={{ fontSize: '11px', lineHeight: 1.2, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                    {it.title || it.folder}
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })()
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              {items.map((item) => {
                const chColor = CHANNEL_COLORS[(item.channel || '').toLowerCase()] || 'var(--neon-cyan)';
                return (
                  <div
                    key={item.folder}
                    style={{
                      background: 'rgba(7, 11, 20, 0.72)',
                      border: '1px solid var(--border-subtle)',
                      borderRadius: '10px',
                      padding: '14px 16px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '10px',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                          <span className="font-mono" style={{ fontSize: '12px', fontWeight: 700, color: chColor }}>
                            @{item.channel}
                          </span>
                          <span className="font-mono" style={{
                            fontSize: '11px', padding: '2px 8px', borderRadius: '999px',
                            background: item.status === 'published' ? 'rgba(16,185,129,0.15)' : item.status === 'story_pending' ? 'rgba(168,85,247,0.18)' : item.status === 'paused' ? 'rgba(244,63,94,0.15)' : 'rgba(245,158,11,0.15)',
                            color: item.status === 'published' ? 'var(--neon-green)' : item.status === 'story_pending' ? '#c084fc' : item.status === 'paused' ? 'var(--neon-red)' : 'var(--neon-yellow)',
                          }}>
                            {item.status === 'story_pending' ? 'story bekleniyor' : (item.status || 'queued')}
                          </span>
                          <span className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
                            <Clock size={12} /> {item.publish_at} UTC+3
                          </span>
                          {(() => {
                            const ch = String(item.channel || '').toLowerCase().replace(/^@/, '');
                            const plat = String(item.platform || '').toLowerCase();
                            const hasStory = Boolean(item.files?.story);
                            const storyEnabled = ch === 'dalamanairportsuites' || ch === 'gecelore' || Boolean(item.force_story);
                            if (!hasStory && plat !== 'instagram_story') return null;
                            if (!storyEnabled && plat !== 'instagram_story') return null;
                            let storyTime = item.story_publish_at || '';
                            if (!storyTime && item.publish_at && /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(item.publish_at)) {
                              const [dPart, tPart] = item.publish_at.split(' ');
                              const [hh, mm] = tPart.split(':').map(Number);
                              const total = hh * 60 + mm + Number(item.story_delay_minutes || 25);
                              const nh = String(Math.floor(total / 60) % 24).padStart(2, '0');
                              const nm = String(total % 60).padStart(2, '0');
                              storyTime = `${dPart} ${nh}:${nm}`;
                            }
                            const label = item.story_published
                              ? '✨ Story Yayında'
                              : plat === 'instagram_story'
                              ? `✨ Bağımsız Story (${item.publish_at})`
                              : item.status === 'story_pending'
                              ? `⏳ Story Bekliyor (${storyTime.split(' ')[1] || storyTime})`
                              : `✨ Oto-Story: ${storyTime.split(' ')[1] || '+25dk'} (+25dk)`;
                            return (
                              <span className="font-mono" style={{
                                fontSize: '11px', padding: '2px 8px', borderRadius: '999px',
                                background: item.story_published ? 'rgba(16,185,129,0.15)' : 'rgba(168,85,247,0.16)',
                                color: item.story_published ? 'var(--neon-green)' : '#d8b4fe',
                                border: '1px solid rgba(168,85,247,0.35)',
                              }}>
                                {label}
                              </span>
                            );
                          })()}
                          {String(item.platform || '').toLowerCase().includes('youtube') && (
                            <span className="font-mono" style={{
                              fontSize: '11px', padding: '2px 7px', borderRadius: '999px',
                              background: item.already_scheduled_on_yt ? 'rgba(16,185,129,0.12)' : 'rgba(244,63,94,0.14)',
                              color: item.already_scheduled_on_yt ? 'var(--neon-green)' : 'var(--neon-red)',
                            }}>
                              {item.already_scheduled_on_yt ? 'YT: Zamanlı' : 'YT: Eksik'}
                            </span>
                          )}
                        </div>
                        <div style={{ fontWeight: 600, fontSize: '15px', marginTop: '6px', color: 'var(--text-light)' }}>
                          {item.title || item.folder}
                        </div>
                        <div className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          {item.platform} · {item.folder}
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                        <button onClick={() => openMedia(item, false)} style={btnSec} title="Videoyu Tarayıcıda İzle">
                          <Play size={13} /> Önizle
                        </button>
                        <button onClick={() => openMedia(item, true)} style={btnSec} title="MP4 İndir">
                          <Download size={13} /> İndir
                        </button>
                        {item.scope === 'queue' && item.status !== 'queued' && (
                          <button onClick={() => runAction('approve', item)} style={btnGreen}>
                            <CheckCircle2 size={13} /> Onayla
                          </button>
                        )}
                        {item.scope === 'queue' && item.status === 'queued' && (
                          <button onClick={() => runAction('pause', item)} style={btnSec}>
                            <PauseCircle size={13} /> Duraklat
                          </button>
                        )}
                        {item.scope === 'queue' && (
                          <button onClick={() => runAction('publish_now', item)} style={btnPrimary}>
                            <Send size={13} /> Şimdi Yayınla
                          </button>
                        )}
                        {item.ig_permalink && (
                          <a href={item.ig_permalink} target="_blank" rel="noreferrer" style={{ ...btnGreen, textDecoration: 'none' }}>
                            <ExternalLink size={13} /> Canlı IG
                          </a>
                        )}
                        <button onClick={() => runAction('delete', item)} style={btnDanger} title="Sunucudan Sil">
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: 5-Channel Health + Live Log Terminal */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          <div className="glass-panel">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
              <h2 style={{ margin: 0, fontSize: '16px', fontWeight: 700 }}>Kanal Sağlığı (Meta + YT)</h2>
              <button onClick={() => triggerAutopilot('analytics')} style={{ ...btnSec, padding: '4px 10px', fontSize: '11px' }}>
                Veriyi Güncelle
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
              {['golgesiber', 'gecelore', 'dalamanairportsuites'].map((ch) => {
                const st = igStats[ch];
                const yt = ytStats[ch];
                const win = abWinners[ch]?.winner;
                const qCount = (data?.queued || []).filter((x) => (x.channel || '').toLowerCase() === ch).length;
                return (
                  <div key={ch} style={{
                    background: 'rgba(7,11,20,0.65)', border: '1px solid var(--border-subtle)',
                    borderRadius: '8px', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '6px',
                  }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <div>
                        <div className="font-mono" style={{ fontSize: '13px', fontWeight: 700, color: CHANNEL_COLORS[ch] }}>
                          @{ch}
                        </div>
                        <div className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '2px' }}>
                          IG: {st ? `${st.followers} takipçi · ${st.media_count} gönderi` : 'veri bekleniyor'}
                        </div>
                        {ch !== 'dalamanairportsuites' && (
                          <div className="font-mono" style={{ fontSize: '11px', color: '#fda4af', marginTop: '2px', display: 'flex', alignItems: 'center', gap: '4px' }}>
                            <Tv size={12} /> {yt ? `${yt.subscribers} abone · ${yt.total_views.toLocaleString('tr-TR')} izlenme · ${yt.video_count} video` : 'YT OAuth bekleniyor'}
                          </div>
                        )}
                      </div>
                      <span className="font-mono" style={{
                        fontSize: '11px', padding: '3px 8px', borderRadius: '999px',
                        background: 'rgba(16,185,129,0.14)', color: 'var(--neon-green)',
                      }}>
                        {qCount} kuyrukta
                      </span>
                    </div>
                    {win && (
                      <div className="font-mono" style={{
                        fontSize: '11px', padding: '4px 8px', borderRadius: '6px',
                        background: 'rgba(245,158,11,0.12)', color: '#fbbf24', border: '1px solid rgba(245,158,11,0.28)',
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                      }}>
                        <Trophy size={12} /> Kazanan Format: {win.format} {win.verified_48h ? '(48s Doğrulandı)' : '(İlk Veri)'}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          {/* Manuel Görevler & Telegram Hatırlatıcılar */}
          <div className="glass-panel">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Bell size={15} style={{ color: 'var(--neon-cyan)' }} />
                <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Hatırlatıcılar &amp; Manuel Görevler</h2>
              </div>
              <span className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                {reminders.filter((r) => !r.done).length} açık
              </span>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', marginBottom: '12px' }}>
              {reminders.map((r) => (
                <div key={r.id} style={{
                  background: 'rgba(7,11,20,0.72)', border: '1px solid var(--border-subtle)',
                  borderRadius: '8px', padding: '10px 12px', opacity: r.done ? 0.55 : 1,
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '8px' }}>
                    <button
                      onClick={() => toggleReminder(r)}
                      style={{ background: 'transparent', border: 'none', color: r.done ? 'var(--neon-green)' : 'var(--text-light)', cursor: 'pointer', display: 'flex', alignItems: 'flex-start', gap: '8px', textAlign: 'left', padding: 0, fontSize: '13px', fontWeight: 600 }}
                    >
                      {r.done ? <CheckSquare size={16} /> : <Square size={16} />}
                      <span style={{ textDecoration: r.done ? 'line-through' : 'none' }}>{r.title}</span>
                    </button>
                    <button onClick={() => deleteReminder(r.id)} style={{ background: 'transparent', border: 'none', color: 'var(--text-muted)', cursor: 'pointer', padding: 0 }}>
                      <Trash2 size={13} />
                    </button>
                  </div>
                  {r.remind_at && (
                    <div className="font-mono" style={{ fontSize: '11px', color: 'var(--neon-yellow)', marginTop: '4px', marginLeft: '24px' }}>
                      ⏰ {r.remind_at} UTC+3 {r.notified ? '· Telegram gönderildi' : '· @d8el_bot hatırlatacak'}
                    </div>
                  )}
                  {r.copy_text && (
                    <div style={{ marginTop: '6px', marginLeft: '24px', display: 'flex', flexDirection: 'column', gap: '6px' }}>
                      <pre className="font-mono" style={{ margin: 0, fontSize: '11px', color: '#cbd5e1', whiteSpace: 'pre-wrap', background: 'rgba(0,0,0,0.35)', padding: '8px', borderRadius: '6px' }}>
                        {r.copy_text}
                      </pre>
                      <button onClick={() => copyText(r.copy_text)} style={{ ...btnSec, alignSelf: 'flex-start', padding: '4px 8px', fontSize: '11px' }}>
                        <Copy size={12} /> Metni Kopyala
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>

            <form onSubmit={addReminder} style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              <input
                value={remTitle}
                onChange={(e) => setRemTitle(e.target.value)}
                placeholder="Yeni hatırlatıcı başlığı..."
                style={{ background: 'rgba(7,11,20,0.8)', border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '7px 10px', color: '#fff', fontSize: '12px' }}
              />
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  value={remAt}
                  onChange={(e) => setRemAt(e.target.value)}
                  placeholder="2026-12-09 18:00"
                  className="font-mono"
                  style={{ flex: 1, background: 'rgba(7,11,20,0.8)', border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '6px 8px', color: '#fff', fontSize: '11px' }}
                />
                <button type="submit" style={{ ...btnPrimary, padding: '6px 12px', fontSize: '12px' }}>
                  <Plus size={13} /> Ekle
                </button>
              </div>
              <input
                value={remNote}
                onChange={(e) => setRemNote(e.target.value)}
                placeholder="Kopyalanacak not / link (opsiyonel)"
                style={{ background: 'rgba(7,11,20,0.8)', border: '1px solid var(--border-subtle)', borderRadius: '6px', padding: '6px 8px', color: '#cbd5e1', fontSize: '11px' }}
              />
            </form>
          </div>

          {/* Shorts -> Uzun Belgesel Dönüşüm Radarı (AGENTS.md Kural 9) */}
          <div className="glass-panel">
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <Flame size={16} style={{ color: '#fb923c' }} />
              <h2 style={{ margin: 0, fontSize: '15px', fontWeight: 700 }}>Shorts → Uzun Belgesel Radarı</h2>
            </div>
            {radar.length === 0 ? (
              <div className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                Yeni veriler geldikçe %1.5+ DM paylaşımı veya 250+ izlenme alan kazanan Short&apos;lar burada &quot;🔥 Uzun Belgesele Büyüt&quot; etiketiyle listelenir.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {radar.slice(0, 4).map((r, idx) => (
                  <a
                    key={idx}
                    href={r.permalink}
                    target="_blank"
                    rel="noreferrer"
                    style={{
                      textDecoration: 'none', background: 'rgba(251,146,60,0.08)',
                      border: '1px solid rgba(251,146,60,0.28)', borderRadius: '8px',
                      padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '3px',
                    }}
                  >
                    <div className="font-mono" style={{ fontSize: '11px', color: '#fb923c', fontWeight: 700 }}>
                      🔥 Uzun Belgesele Büyüt · @{r.channel} ({r.platform})
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-light)', fontWeight: 600 }}>{r.title}</div>
                    <div className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)' }}>
                      {r.reason} · {r.format}
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>

          {/* Proaktif Token & Yayın Sağlık Bekçisi */}
          {(health.checks || []).length > 0 && (
            <div className="glass-panel" style={{ padding: '14px 16px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '8px' }}>
                <span className="font-mono" style={{ fontSize: '12px', fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                  <ShieldCheck size={14} style={{ color: 'var(--neon-green)' }} /> Token &amp; Servis Bekçisi
                </span>
                <button onClick={() => triggerAutopilot('health')} style={{ ...btnSec, padding: '3px 8px', fontSize: '11px' }}>
                  Test Et
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {health.checks.map((c, i) => (
                  <span
                    key={i}
                    title={c.detail}
                    className="font-mono"
                    style={{
                      fontSize: '11px', padding: '3px 8px', borderRadius: '999px',
                      background: c.status === 'ok' ? 'rgba(16,185,129,0.14)' : c.status === 'error' ? 'rgba(244,63,94,0.16)' : 'rgba(245,158,11,0.14)',
                      color: c.status === 'ok' ? 'var(--neon-green)' : c.status === 'error' ? 'var(--neon-red)' : 'var(--neon-yellow)',
                    }}
                  >
                    {c.service}
                  </span>
                ))}
              </div>
            </div>
          )}

          <div className="glass-panel" style={{ padding: '16px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '10px' }}>
              <Terminal size={15} style={{ color: 'var(--neon-cyan)' }} />
              <span className="font-mono" style={{ fontSize: '12px', fontWeight: 700 }}>autopilot.log (LXC Canlı)</span>
            </div>
            <div className="font-mono" style={{
              background: '#050810', borderRadius: '8px', padding: '12px',
              maxHeight: '280px', overflowY: 'auto', fontSize: '11px', lineHeight: 1.55,
              color: '#94a3b8', border: '1px solid rgba(148,163,184,0.1)',
            }}>
              {(data?.logs || []).length === 0 ? (
                <div>Henüz LXC log kaydı yok.</div>
              ) : (
                data.logs.map((line, i) => (
                  <div key={i} style={{ color: line.includes('[ERROR]') ? 'var(--neon-red)' : line.includes('[OK]') ? 'var(--neon-green)' : '#94a3b8' }}>
                    {line}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Calendar Card Detail Modal */}
      {selectedItem && (
        <div
          onClick={() => setSelectedItem(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 1900, background: 'rgba(4,7,14,0.82)',
            backdropFilter: 'blur(6px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-panel"
            style={{ maxWidth: '540px', width: '100%', display: 'flex', flexDirection: 'column', gap: '14px', borderLeft: `4px solid ${CHANNEL_COLORS[(selectedItem.channel || '').toLowerCase()] || 'var(--neon-cyan)'}` }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
              <div>
                <div className="font-mono" style={{ fontSize: '12px', color: CHANNEL_COLORS[(selectedItem.channel || '').toLowerCase()] || 'var(--neon-cyan)', fontWeight: 700 }}>
                  @{selectedItem.channel} · {getFormatMeta(selectedItem).icon} {getFormatMeta(selectedItem).tag}
                </div>
                <div style={{ fontWeight: 700, fontSize: '16px', marginTop: '4px' }}>{selectedItem.title || selectedItem.folder}</div>
                <div className="font-mono" style={{ fontSize: '11px', color: 'var(--text-muted)', marginTop: '4px' }}>
                  🕒 {selectedItem.publish_at} UTC+3 · Durum: {selectedItem.status || 'queued'}
                  {selectedItem.playlist ? ` · 📂 ${selectedItem.playlist}` : ''}
                </div>
              </div>
              <button onClick={() => setSelectedItem(null)} style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>

            {(selectedItem.instagram_caption || selectedItem.description) && (
              <div style={{ fontSize: '12px', color: '#cbd5e1', background: 'rgba(7,11,20,0.65)', padding: '10px 12px', borderRadius: '8px', maxHeight: '140px', overflowY: 'auto', whiteSpace: 'pre-wrap' }}>
                {selectedItem.instagram_caption || selectedItem.description}
              </div>
            )}

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
              <button onClick={() => { const it = selectedItem; setSelectedItem(null); openMedia(it, false); }} style={btnSec}>
                <Play size={13} /> Önizle
              </button>
              <button onClick={() => openMedia(selectedItem, true)} style={btnSec}>
                <Download size={13} /> İndir
              </button>
              {selectedItem.yt_video_id && (
                <a
                  href={`https://studio.youtube.com/video/${selectedItem.yt_video_id}/edit`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ ...btnSec, textDecoration: 'none', color: '#f43f5e', borderColor: 'rgba(244,63,94,0.4)' }}
                >
                  <ExternalLink size={13} /> YT Studio (İlişkili Video)
                </a>
              )}
              {selectedItem.status !== 'published' && (
                <>
                  <button onClick={() => { runAction('pause', selectedItem); setSelectedItem(null); }} style={btnSec}>
                    <PauseCircle size={13} /> Duraklat
                  </button>
                  <button onClick={() => { runAction('publish_now', selectedItem); setSelectedItem(null); }} style={btnPrimary}>
                    <Send size={13} /> Şimdi Yayınla
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Video Preview Modal */}
      {previewItem && previewUrl && (
        <div
          onClick={closePreview}
          style={{
            position: 'fixed', inset: 0, zIndex: 2000, background: 'rgba(4,7,14,0.85)',
            backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '20px',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="glass-panel"
            style={{ maxWidth: '460px', width: '100%', display: 'flex', flexDirection: 'column', gap: '12px' }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ fontWeight: 700, fontSize: '15px' }}>{previewItem.title || previewItem.folder}</div>
              <button onClick={closePreview} style={{ background: 'transparent', border: 'none', color: '#fff', cursor: 'pointer' }}>
                <X size={20} />
              </button>
            </div>
            <video src={previewUrl} controls autoPlay style={{ width: '100%', maxHeight: '72vh', borderRadius: '8px', background: '#000' }} />
          </div>
        </div>
      )}
    </div>
  );
}

const btnBase = {
  display: 'inline-flex', alignItems: 'center', gap: '5px',
  padding: '6px 10px', borderRadius: '6px', cursor: 'pointer',
  fontSize: '12px', fontWeight: 600,
};
const btnSec = { ...btnBase, background: 'transparent', color: '#e2e8f0', border: '1px solid rgba(148,163,184,0.22)' };
const btnPrimary = { ...btnBase, background: '#00e5c8', color: '#070b14', border: 'none' };
const btnGreen = { ...btnBase, background: 'rgba(16,185,129,0.16)', color: '#10b981', border: '1px solid rgba(16,185,129,0.35)' };
const btnDanger = { ...btnBase, background: 'rgba(244,63,94,0.14)', color: '#f43f5e', border: '1px solid rgba(244,63,94,0.32)' };
