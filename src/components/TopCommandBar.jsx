import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Search, ShieldCheck, Globe, Wifi } from 'lucide-react';

const ROUTE_META = {
  '/': { title: 'Komuta Merkezi', subtitle: 'Servisler & Hızlı Erişim' },
  '/audit': { title: 'NOC Audit', subtitle: 'Canlı Sistem, Disk & Yedek Denetimi' },
  '/admin': { title: 'Yönetim Paneli', subtitle: 'Servis, Kullanıcı & Isı Haritası' }
};

const TopCommandBar = ({ linksCount = 0, onOpenSpotlight }) => {
  const location = useLocation();
  const [currentTime, setCurrentTime] = useState(new Date());
  const [wanStatus, setWanStatus] = useState({ online: true, publicIp: null });

  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    let active = true;
    const fetchWan = () => {
      const token = localStorage.getItem('golgeToken');
      const backendUrl = `http://${window.location.hostname}:3001`;
      fetch(`${backendUrl}/api/wan-status`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {}
      })
        .then(r => (r.ok ? r.json() : null))
        .then(data => {
          if (active && data && typeof data.online !== 'undefined') {
            setWanStatus(data);
          }
        })
        .catch(() => {});
    };

    fetchWan();
    const interval = setInterval(fetchWan, 60000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  const meta = ROUTE_META[location.pathname] || ROUTE_META['/'];
  const timeStr = currentTime.toLocaleTimeString('tr-TR', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit'
  });

  return (
    <header
      style={{
        position: 'sticky',
        top: 0,
        zIndex: 80,
        height: '60px',
        padding: '0 24px',
        background: 'rgba(7, 11, 20, 0.86)',
        backdropFilter: 'blur(14px)',
        WebkitBackdropFilter: 'blur(14px)',
        borderBottom: '1px solid var(--border-subtle)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '16px'
      }}
    >
      {/* Sol: Sayfa Başlığı + Spotlight Kısayolu */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '16px', minWidth: 0 }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: '10px', minWidth: 0 }}>
          <span style={{ fontWeight: 700, fontSize: '0.98rem', color: 'var(--text-light)', whiteSpace: 'nowrap' }}>
            {meta.title}
          </span>
          <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {meta.subtitle}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenSpotlight}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '8px',
            background: 'rgba(255, 255, 255, 0.03)',
            border: '1px solid var(--border-subtle)',
            borderRadius: '8px',
            padding: '5px 10px',
            color: 'var(--text-muted)',
            cursor: 'pointer',
            fontFamily: 'inherit',
            fontSize: '0.78rem'
          }}
          title="Hızlı Servis Arama (Ctrl+K)"
        >
          <Search size={13} />
          <span>Ara...</span>
          <kbd
            className="font-mono"
            style={{
              fontSize: '0.7rem',
              padding: '1px 5px',
              borderRadius: '4px',
              background: 'rgba(255,255,255,0.06)',
              color: 'var(--text-light)',
              border: '1px solid rgba(255,255,255,0.08)'
            }}
          >
            Ctrl+K
          </kbd>
        </button>
      </div>

      {/* Sağ: Kompakt SOC Telemetri Şeridi */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0 }}>
        <span
          className="font-mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '6px',
            fontSize: '0.74rem',
            fontWeight: 700,
            color: 'var(--neon-green)',
            background: 'rgba(16, 185, 129, 0.1)',
            border: '1px solid rgba(16, 185, 129, 0.25)',
            padding: '3px 9px',
            borderRadius: '6px'
          }}
        >
          <span
            className="animate-pulse"
            style={{ width: '6px', height: '6px', borderRadius: '50%', background: 'var(--neon-green)' }}
          />
          SOC AKTİF
        </span>

        <span
          className="font-mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '0.74rem',
            color: wanStatus.online ? 'var(--neon-cyan)' : 'var(--neon-red)',
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid var(--border-subtle)',
            padding: '3px 9px',
            borderRadius: '6px'
          }}
          title="Dış WAN IP"
        >
          {wanStatus.online ? <Globe size={12} /> : <Wifi size={12} />}
          {wanStatus.online ? (wanStatus.publicIp || 'WAN OK') : 'OFFLINE'}
        </span>

        <span
          className="font-mono"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '5px',
            fontSize: '0.74rem',
            color: 'var(--text-muted)'
          }}
        >
          <ShieldCheck size={13} style={{ color: 'var(--neon-cyan)' }} />
          {linksCount} Servis
        </span>

        <span
          className="font-mono"
          style={{
            fontSize: '0.82rem',
            fontWeight: 700,
            color: 'var(--text-light)',
            paddingLeft: '8px',
            borderLeft: '1px solid var(--border-subtle)'
          }}
        >
          {timeStr}
        </span>
      </div>
    </header>
  );
};

export default TopCommandBar;
