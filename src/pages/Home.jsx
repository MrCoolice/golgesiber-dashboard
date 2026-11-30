import { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  DndContext,
  closestCenter,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from '@dnd-kit/core';
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  useSortable,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { Info, Star, ExternalLink, Activity, Cpu, Server, HardDrive, ShieldCheck } from 'lucide-react';
import InfoDrawer from '../components/InfoDrawer';
import { RenderHomelabIcon, matchHomelabIcon } from '../utils/homelabIcons';

const SortableLinkCard = ({ 
  link, 
  backendUrl, 
  onPingHeatmap, 
  onOpenInfo, 
  isPinned, 
  onTogglePin,
  matomoStats,
  liveGuest
}) => {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: link.id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
    zIndex: isDragging ? 100 : 1,
    position: 'relative',
    opacity: isDragging ? 0.8 : 1,
  };

  const href = (link.url && !link.url.startsWith('http')) ? `http://${link.url}` : link.url;
  
  // Icon Resolution: 1. Manual Homelab Icon -> 2. Uploaded / Fetched URL -> 3. Auto Matched Homelab -> 4. Letter Initials
  const isHomelab = link.icon && link.icon.startsWith('homelab:');
  const homelabKey = isHomelab ? link.icon.replace('homelab:', '') : null;
  const autoMatchedKey = (!link.icon || link.icon.trim() === '') ? matchHomelabIcon(`${link.title} ${link.url}`) : null;

  // Determine LAN vs WAN
  const testStr = `${link.url || ''} ${link.ip || ''}`.toLowerCase();
  const isLan = testStr.includes('10.') || testStr.includes('192.168.') || testStr.includes('172.') || testStr.includes('localhost') || testStr.includes('.local');

  // Quiet-Luxury NOC Hairline Border & Subtle Hover
  const hasCustomColour = link.colour && link.colour.startsWith('#') && link.colour.toLowerCase() !== '#161b1f' && link.colour.toLowerCase() !== '#161b22';
  const accentColour = hasCustomColour ? link.colour : 'var(--neon-cyan)';
  const borderStyle = '1px solid var(--border-subtle)';
  const defaultShadow = '0 2px 12px rgba(0, 0, 0, 0.24)';
  const hoverShadow = `0 8px 24px rgba(0, 0, 0, 0.42), 0 0 0 1px ${accentColour}33`;

  return (
    <div ref={setNodeRef} style={style} {...attributes} {...listeners}>
      <div 
        className="glass-panel glow-card" 
        style={{ 
          height: '100%', 
          cursor: 'grab', 
          position: 'relative', 
          display: 'flex', 
          flexDirection: 'column', 
          padding: '16px',
          border: borderStyle,
          boxShadow: defaultShadow,
          transition: 'border-color 0.25s ease, box-shadow 0.25s ease'
        }}
        onMouseEnter={e => {
          e.currentTarget.style.borderColor = accentColour;
          e.currentTarget.style.boxShadow = hoverShadow;
        }}
        onMouseLeave={e => {
          e.currentTarget.style.border = borderStyle;
          e.currentTarget.style.boxShadow = defaultShadow;
        }}
      >
        {/* Subtle Top Accent Glow Line */}
        <div style={{
          position: 'absolute',
          top: 0,
          left: '20px',
          right: '20px',
          height: '2px',
          background: `linear-gradient(90deg, transparent, ${accentColour}, transparent)`,
          opacity: 0.85
        }} />

        {/* Action Buttons: Star (Pin) & Info Drawer */}
        <div style={{ position: 'absolute', top: '12px', right: '12px', display: 'flex', gap: '6px', zIndex: 10 }}>
          {/* Star Button */}
          <button 
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onTogglePin(link.id);
            }}
            style={{
              background: isPinned ? 'rgba(251, 191, 36, 0.15)' : 'rgba(255,255,255,0.06)',
              border: `1px solid ${isPinned ? '#FBBF24' : 'rgba(255,255,255,0.12)'}`,
              borderRadius: '6px',
              color: isPinned ? '#FBBF24' : 'var(--text-muted)',
              width: '28px',
              height: '28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            title={isPinned ? 'Sık Kullanılanlardan Kaldır' : 'Sık Kullanılanlara Ekle'}
          >
            <Star size={14} fill={isPinned ? '#FBBF24' : 'none'} />
          </button>

          {/* Info Drawer Button */}
          <button 
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onOpenInfo(link);
            }}
            style={{
              background: 'rgba(255,255,255,0.06)',
              border: '1px solid rgba(0, 229, 200, 0.25)',
              borderRadius: '6px',
              color: 'var(--text-muted)',
              width: '28px',
              height: '28px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              transition: 'all 0.2s ease'
            }}
            onMouseEnter={e => { 
              e.currentTarget.style.color = 'var(--neon-cyan)'; 
              e.currentTarget.style.borderColor = 'var(--neon-cyan)';
              e.currentTarget.style.boxShadow = '0 0 10px rgba(0, 229, 200, 0.3)';
            }}
            onMouseLeave={e => { 
              e.currentTarget.style.color = 'var(--text-muted)'; 
              e.currentTarget.style.borderColor = 'rgba(0, 229, 200, 0.25)';
              e.currentTarget.style.boxShadow = 'none';
            }}
            title="Servis Notları & Ağ Bilgileri"
          >
            <Info size={15} />
          </button>
        </div>

        <a 
          href={href} 
          target="_blank" 
          rel="noopener noreferrer" 
          style={{ textDecoration: 'none', color: 'inherit', height: '100%', display: 'flex', flexDirection: 'column' }}
          onClick={(e) => {
            if (isDragging) e.preventDefault();
            else onPingHeatmap(link.id);
          }}
          onAuxClick={(e) => {
            if (e.button === 1 && !isDragging) onPingHeatmap(link.id);
          }}
        >
          <div style={{ display: 'flex', gap: '15px', alignItems: 'flex-start', paddingRight: '68px' }}>
            {/* Icon Box */}
            <div style={{ 
              width: '48px', 
              height: '48px', 
              borderRadius: '12px', 
              background: 'rgba(255,255,255,0.05)', 
              border: `1px solid ${hasCustomColour ? `${accentColour}50` : 'rgba(255,255,255,0.1)'}`, 
              display: 'flex', 
              alignItems: 'center', 
              justifyContent: 'center', 
              flexShrink: 0, 
              padding: '8px' 
            }}>
              {isHomelab ? (
                <RenderHomelabIcon iconKey={homelabKey} />
              ) : link.icon ? (
                <img 
                  src={link.icon.startsWith('http') ? link.icon : `${backendUrl}${link.icon.startsWith('/') ? '' : '/'}${link.icon}`} 
                  alt="" 
                  style={{ width: '100%', height: '100%', objectFit: 'contain' }} 
                  onError={(e) => { 
                    if (e.target.dataset.failed) return;
                    e.target.dataset.failed = true;
                    e.target.style.display = 'none'; 
                  }} 
                />
              ) : autoMatchedKey ? (
                <RenderHomelabIcon iconKey={autoMatchedKey} />
              ) : (
                <span style={{ color: accentColour, fontWeight: 'bold', fontSize: '18px' }}>
                  {(link.title || 'U').substring(0, 2).toUpperCase()}
                </span>
              )}
            </div>

            {/* Title & Desc */}
            <div style={{ overflow: 'hidden', flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '4px' }}>
                <h3 style={{ color: 'var(--text-light)', margin: 0, fontSize: '1.05rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {link.title}
                </h3>
              </div>
              
              {link.appdescription && (
                <p style={{ color: 'var(--text-muted)', fontSize: '12px', margin: '0 0 8px 0', lineHeight: '1.4', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                  {link.appdescription}
                </p>
              )}
              
              <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                {/* LAN vs WAN Badge */}
                <span style={{
                  fontSize: '9px',
                  fontWeight: 'bold',
                  padding: '1px 5px',
                  borderRadius: '3px',
                  border: `1px solid ${isLan ? 'rgba(0, 255, 102, 0.4)' : 'rgba(168, 85, 247, 0.4)'}`,
                  background: isLan ? 'rgba(0, 255, 102, 0.12)' : 'rgba(168, 85, 247, 0.15)',
                  color: isLan ? 'var(--neon-green)' : '#C084FC',
                }}>
                  {isLan ? 'LAN' : 'WAN ↗'}
                </span>

                {link.ip && (
                  <span style={{ color: 'var(--neon-green)', fontSize: '10px', background: 'rgba(0,255,102,0.1)', padding: '1px 6px', borderRadius: '4px', fontFamily: 'monospace' }}>
                    {link.ip}
                  </span>
                )}

                {liveGuest && (
                  <>
                    <span
                      title={`Proxmox ${liveGuest.type} ${liveGuest.id} (${liveGuest.name}) — ${liveGuest.status}`}
                      style={{
                        color: liveGuest.status === 'running' ? 'var(--neon-cyan)' : '#fbbf24',
                        fontSize: '10px',
                        background: liveGuest.status === 'running' ? 'rgba(0, 229, 200, 0.12)' : 'rgba(251, 191, 36, 0.14)',
                        border: `1px solid ${liveGuest.status === 'running' ? 'rgba(0, 229, 200, 0.35)' : 'rgba(251, 191, 36, 0.4)'}`,
                        padding: '1px 6px',
                        borderRadius: '4px',
                        fontFamily: 'monospace',
                        fontWeight: 600
                      }}
                    >
                      {liveGuest.status === 'running'
                        ? `● ${liveGuest.type} ${liveGuest.id} · ${liveGuest.cores}C/${liveGuest.memory_mb >= 1024 ? `${Math.round(liveGuest.memory_mb / 1024)}G` : `${liveGuest.memory_mb}M`}`
                        : `🌙 ${liveGuest.type} ${liveGuest.id} · Kapalı`}
                    </span>
                    {liveGuest.updates > 0 && (
                      <span
                        title={`${liveGuest.updates} bekleyen paket güncellemesi`}
                        style={{
                          color: 'var(--neon-yellow)',
                          fontSize: '10px',
                          background: 'rgba(255, 204, 0, 0.14)',
                          border: '1px solid rgba(255, 204, 0, 0.4)',
                          padding: '1px 6px',
                          borderRadius: '4px',
                          fontFamily: 'monospace',
                          fontWeight: 700
                        }}
                      >
                        ▲ {liveGuest.updates} upd
                      </span>
                    )}
                  </>
                )}

                {/* Matomo Daily Visitor Counter Badge (Multi-Site Support) */}
                {(() => {
                  if (!matomoStats || !matomoStats.configured) return null;
                  const title = (link.title || '').toLowerCase();
                  const rawUrl = (link.url || '').toLowerCase();

                  let cleanHost;
                  try {
                    cleanHost = new URL((rawUrl.startsWith('http') ? rawUrl : 'http://' + rawUrl)).hostname.toLowerCase();
                  } catch {
                    cleanHost = rawUrl;
                  }

                  let count = null;
                  let label = 'Ziyaret';

                  if (title.includes('matomo') || cleanHost.includes('matomo')) {
                    count = matomoStats.total;
                    label = 'Toplam Ziyaret';
                  } else if (cleanHost === 'golgesiber.com' || cleanHost === 'www.golgesiber.com' || title.includes('gölgesiber v3') || title.includes('golgesiber v3')) {
                    count = matomoStats.sites?.['4'];
                  } else if (cleanHost.includes('golgekitabevi.com') || title.includes('kitabevi')) {
                    count = matomoStats.sites?.['2'];
                  } else if (cleanHost.includes('dalamanairportsuites.com') || title.includes('dalaman') || title.includes('casa turka')) {
                    count = matomoStats.sites?.['5'];
                  }

                  if (count === null || typeof count === 'undefined') return null;

                  return (
                    <span 
                      title={`Bugünkü tekil ziyaretçi sayısı (Matomo Analitik)`}
                      style={{
                        color: '#E0AAFF',
                        fontSize: '10px',
                        background: 'rgba(147, 51, 234, 0.2)',
                        border: '1px solid rgba(147, 51, 234, 0.45)',
                        padding: '1px 6px',
                        borderRadius: '4px',
                        fontWeight: 'bold',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '4px'
                      }}
                    >
                      <Activity size={10} color="#C084FC" />
                      {count} {label} (Bugün)
                    </span>
                  );
                })()}
              </div>
            </div>
          </div>
        </a>

      </div>
    </div>
  );
};

const Home = () => {
  const [links, setLinks] = useState([]);
  const [error, setError] = useState(false);
  const [selectedInfoLink, setSelectedInfoLink] = useState(null);
  const [pinnedIds, setPinnedIds] = useState([]);
  const [matomoStats, setMatomoStats] = useState(null);
  const [liveAudit, setLiveAudit] = useState(null);
  const [liveGuestsByIp, setLiveGuestsByIp] = useState({});
  const backendUrl = `http://${window.location.hostname}:3001`;

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 5,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    })
  );

  useEffect(() => {
    const token = localStorage.getItem('golgeToken');
    const authHeaders = token ? { 'Authorization': `Bearer ${token}` } : {};

    // Fetch Links
    fetch(`${backendUrl}/api/links`, { headers: authHeaders })
      .then(r => r.json())
      .then(data => setLinks(Array.isArray(data) ? data : []))
      .catch(e => {
        console.error("Link Fetch Error:", e);
        setError(true);
      });

    // Fetch Preferences (Pinned links)
    fetch(`${backendUrl}/api/preferences`, { headers: authHeaders })
      .then(r => r.json())
      .then(prefs => {
        if (prefs && Array.isArray(prefs.pinnedIds)) {
          setPinnedIds(prefs.pinnedIds);
        }
      })
      .catch(() => {});

    // Fetch Matomo daily visits if configured
    fetch(`${backendUrl}/api/matomo-stats`, { headers: authHeaders })
      .then(r => r.json())
      .then(data => {
        if (data && data.configured) {
          setMatomoStats(data);
        }
      })
      .catch(() => {});

    // Fetch Live Proxmox Audit for real-time card status badges & Bento strip
    fetch(`${backendUrl}/api/live-audit`, { headers: authHeaders })
      .then(r => (r.ok ? r.json() : null))
      .then(audit => {
        if (audit && Array.isArray(audit.guests)) {
          setLiveAudit(audit);
          const map = {};
          audit.guests.forEach(g => {
            if (g.ip && g.ip !== '-') {
              const cleanIp = g.ip.split('/')[0].split(' ')[0].trim();
              map[cleanIp] = g;
            }
          });
          setLiveGuestsByIp(map);
        }
      })
      .catch(() => {});
  }, [backendUrl]);

  const pingHeatmap = (id) => {
    const token = localStorage.getItem('golgeToken');
    fetch(`${backendUrl}/api/heatmap`, {
      method: 'POST',
      keepalive: true,
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`
      },
      body: JSON.stringify({ id: String(id) })
    }).catch(console.error);
  };

  const handleTogglePin = (id) => {
    const token = localStorage.getItem('golgeToken');
    setPinnedIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      // Save to preferences
      fetch(`${backendUrl}/api/preferences`, {
        headers: token ? { 'Authorization': `Bearer ${token}` } : {}
      })
        .then(r => r.json())
        .then(currentPrefs => {
          fetch(`${backendUrl}/api/preferences`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'Authorization': `Bearer ${token}`
            },
            body: JSON.stringify({ ...(currentPrefs || {}), pinnedIds: next })
          }).catch(console.error);
        })
        .catch(() => {});

      return next;
    });
  };

  const handleOpenAllInGroup = (catLinks) => {
    let blocked = false;
    catLinks.forEach((link, idx) => {
      const targetUrl = (link.url && !link.url.startsWith('http')) ? `http://${link.url}` : link.url;
      try {
        const win = window.open(targetUrl, '_blank', 'noopener,noreferrer');
        if (!win && idx > 0) blocked = true;
      } catch {
        blocked = true;
      }
      pingHeatmap(link.id);
    });

    if (blocked) {
      alert("Tarayıcınız birden fazla sekme açılmasını engelledi. Lütfen adres çubuğunun en sağındaki 'Pop-up engellendi' 🚫 simgesine tıklayıp '10.10.10.101 için pop-up'lara her zaman izin ver' seçeneğini işaretleyin.");
    }
  };

  const handleDragEnd = (event) => {
    const { active, over } = event;

    if (active.id !== over?.id) {
      setLinks((items) => {
        const oldIndex = items.findIndex((item) => item.id === active.id);
        const newIndex = items.findIndex((item) => item.id === over.id);

        const newLinks = arrayMove(items, oldIndex, newIndex);
        
        // Save order to backend
        const token = localStorage.getItem('golgeToken');
        fetch(`${backendUrl}/api/links`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify(newLinks)
        }).catch(console.error);

        return newLinks;
      });
    }
  };

  const pinnedLinks = links.filter(l => pinnedIds.includes(l.id));

  const groupedLinks = links.reduce((acc, link) => {
    const cat = (link.category && link.category.trim() !== '') ? link.category.trim() : 'Genel Servisler';
    if (!acc[cat]) acc[cat] = [];
    acc[cat].push(link);
    return acc;
  }, {});

  const auditGuests = liveAudit?.guests || [];
  const runningGuests = auditGuests.filter(g => g.status === 'running').length;
  const totalUpdates = (liveAudit?.host?.pending_updates || 0) + auditGuests.reduce((a, g) => a + (g.updates || 0), 0);
  const deadBackupsCount = (liveAudit?.backups?.dead_backups || []).length;
  const memPct = liveAudit?.host?.mem_total_mb
    ? Math.round((liveAudit.host.mem_used_mb / liveAudit.host.mem_total_mb) * 100)
    : null;
  const zfsOk = (liveAudit?.host?.zfs_health || '').toLowerCase().includes('healthy');

  return (
    <div style={{ maxWidth: '1400px', margin: '0 auto', position: 'relative' }}>
      
      {/* Bento Canlı Telemetri Şeridi (Tıklayınca /audit'e gider) */}
      {liveAudit && (
        <Link
          to="/audit"
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))',
            gap: '12px',
            marginBottom: '28px',
            textDecoration: 'none',
            color: 'inherit'
          }}
          title="Detaylı Canlı NOC Audit ekranını aç"
        >
          <div className="glass-panel" style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Host RAM · pvenew</div>
              <div className="font-mono" style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-light)', marginTop: '4px' }}>
                %{memPct ?? '-'} <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 400 }}>({Math.round((liveAudit.host?.mem_used_mb || 0) / 1024)}/{Math.round((liveAudit.host?.mem_total_mb || 0) / 1024)} GB)</span>
              </div>
            </div>
            <Cpu size={18} style={{ color: 'var(--neon-cyan)' }} />
          </div>

          <div className="glass-panel" style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Canlı VM / LXC</div>
              <div className="font-mono" style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--neon-green)', marginTop: '4px' }}>
                {runningGuests} <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)', fontWeight: 400 }}>/ {auditGuests.length} aktif</span>
              </div>
            </div>
            <Server size={18} style={{ color: 'var(--neon-green)' }} />
          </div>

          <div className="glass-panel" style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>ZFS & Depolama</div>
              <div className="font-mono" style={{ fontSize: '0.95rem', fontWeight: 700, color: zfsOk ? 'var(--neon-green)' : 'var(--neon-red)', marginTop: '4px' }}>
                {zfsOk ? '✓ Sağlıklı' : (liveAudit.host?.zfs_health || 'Kontrol Et')}
              </div>
            </div>
            <HardDrive size={18} style={{ color: zfsOk ? 'var(--neon-cyan)' : 'var(--neon-red)' }} />
          </div>

          <div className="glass-panel" style={{ padding: '14px 16px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <div>
              <div style={{ fontSize: '0.72rem', color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Güncelleme & Yedek</div>
              <div className="font-mono" style={{ fontSize: '0.95rem', fontWeight: 700, color: deadBackupsCount > 0 ? 'var(--neon-red)' : totalUpdates > 0 ? 'var(--neon-yellow)' : 'var(--neon-green)', marginTop: '4px' }}>
                {totalUpdates > 0 ? `${totalUpdates} paket` : 'Tümü Güncel'} · {deadBackupsCount === 0 ? '0 ölü' : `${deadBackupsCount} ölü!`}
              </div>
            </div>
            <ShieldCheck size={18} style={{ color: deadBackupsCount > 0 ? 'var(--neon-red)' : 'var(--neon-cyan)' }} />
          </div>
        </Link>
      )}
      
      {error && (
        <div style={{ padding: '15px', background: 'rgba(255,0,0,0.1)', color: 'var(--neon-red)', border: '1px solid var(--neon-red)', borderRadius: '8px', marginBottom: '25px' }}>
          Backend servisi ile bağlantı kurulamadı. Lütfen sunucunun çalıştığından emin olun.
        </div>
      )}

      {/* Info Drawer */}
      <InfoDrawer 
        isOpen={!!selectedInfoLink} 
        onClose={() => setSelectedInfoLink(null)} 
        link={selectedInfoLink} 
        backendUrl={backendUrl} 
      />

      <div style={{ paddingBottom: '120px' }}>
        
        {/* ⭐ SIK KULLANILANLAR (PINNED FAVORITES) SECTION */}
        {pinnedLinks.length > 0 && (
          <div style={{ 
            marginBottom: '45px', 
            background: 'rgba(251, 191, 36, 0.03)', 
            border: '1px solid rgba(251, 191, 36, 0.2)', 
            borderRadius: '16px', 
            padding: '20px' 
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                <Star size={20} color="#FBBF24" fill="#FBBF24" />
                <h2 style={{ margin: 0, color: '#FDE68A', fontSize: '1.15rem', letterSpacing: '1px' }}>
                  SIK KULLANILANLAR
                </h2>
                <span style={{ fontSize: '11px', color: '#FBBF24', background: 'rgba(251, 191, 36, 0.12)', padding: '2px 8px', borderRadius: '10px', border: '1px solid rgba(251, 191, 36, 0.3)' }}>
                  {pinnedLinks.length} Servis
                </span>
              </div>

              <button
                onClick={() => handleOpenAllInGroup(pinnedLinks)}
                style={{
                  background: 'rgba(251, 191, 36, 0.1)',
                  border: '1px solid rgba(251, 191, 36, 0.3)',
                  color: '#FDE68A',
                  borderRadius: '6px',
                  padding: '4px 10px',
                  fontSize: '11px',
                  fontWeight: '600',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px'
                }}
              >
                <ExternalLink size={12} />
                Tümünü Aç ({pinnedLinks.length})
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '20px' }}>
              {pinnedLinks.map(link => {
                const cleanIp = (link.ip || '').split('/')[0].split(' ')[0].trim();
                return (
                <SortableLinkCard 
                  key={'pin-' + link.id} 
                  link={link} 
                  backendUrl={backendUrl} 
                  onPingHeatmap={pingHeatmap} 
                  onOpenInfo={(item) => setSelectedInfoLink(item)}
                  isPinned={true}
                  onTogglePin={handleTogglePin}
                  matomoStats={matomoStats}
                  liveGuest={cleanIp ? liveGuestsByIp[cleanIp] : null}
                />
                );
              })}
            </div>
          </div>
        )}

        {/* MAIN CATEGORIES */}
        <DndContext 
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={handleDragEnd}
        >
          {Object.entries(groupedLinks).map(([category, catLinks]) => (
            <div key={category} style={{ marginBottom: '50px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px', marginBottom: '20px' }}>
                <h2 style={{ 
                  color: 'var(--text-light)', 
                  borderBottom: '1px solid rgba(0,229,200,0.3)', 
                  paddingBottom: '8px', 
                  margin: 0,
                  display: 'inline-block',
                  paddingRight: '20px'
                }}>
                  {category}
                </h2>

                {/* ↗️ İki Tıklamalı Çoklu Açılış Butonu */}
                <button
                  onClick={() => handleOpenAllInGroup(catLinks)}
                  style={{
                    background: 'rgba(0, 229, 200, 0.08)',
                    border: '1px solid rgba(0, 229, 200, 0.25)',
                    color: 'var(--neon-cyan)',
                    borderRadius: '6px',
                    padding: '4px 10px',
                    fontSize: '11px',
                    fontWeight: '600',
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    transition: 'all 0.2s ease'
                  }}
                  onMouseEnter={e => {
                    e.currentTarget.style.background = 'rgba(0, 229, 200, 0.16)';
                    e.currentTarget.style.borderColor = 'var(--neon-cyan)';
                  }}
                  onMouseLeave={e => {
                    e.currentTarget.style.background = 'rgba(0, 229, 200, 0.08)';
                    e.currentTarget.style.borderColor = 'rgba(0, 229, 200, 0.25)';
                  }}
                  title="Bu kategorideki tüm servisleri yeni sekmelerde aç"
                >
                  <ExternalLink size={12} />
                  Hepsini Aç ({catLinks.length})
                </button>
              </div>
              
              <SortableContext 
                items={catLinks.map(l => l.id)}
                strategy={rectSortingStrategy}
              >
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: '20px' }}>
                  {catLinks.map((link) => {
                    const cleanIp = (link.ip || '').split('/')[0].split(' ')[0].trim();
                    return (
                    <SortableLinkCard 
                      key={link.id} 
                      link={link} 
                      backendUrl={backendUrl} 
                      onPingHeatmap={pingHeatmap} 
                      onOpenInfo={(item) => setSelectedInfoLink(item)}
                      isPinned={pinnedIds.includes(link.id)}
                      onTogglePin={handleTogglePin}
                      matomoStats={matomoStats}
                      liveGuest={cleanIp ? liveGuestsByIp[cleanIp] : null}
                    />
                    );
                  })}
                </div>
              </SortableContext>
            </div>
          ))}
        </DndContext>
      </div>
    </div>
  );
};

export default Home;
