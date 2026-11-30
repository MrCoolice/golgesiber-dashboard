import { useState, useEffect, useCallback } from 'react';
import {
  ShieldCheck, Server, HardDrive, RefreshCw, AlertTriangle,
  CheckCircle2, XCircle, Database, Clock, Cpu, Network, Trash2, Copy, Check, Thermometer
} from 'lucide-react';
import { copyText } from '../utils/clipboard';

const LiveAudit = () => {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [filter, setFilter] = useState('all'); // all | running | stopped | updates
  const [copiedMd, setCopiedMd] = useState(false);

  const loadAuditData = useCallback(async () => {
    const token = localStorage.getItem('golgeToken');
    const backendUrl = `http://${window.location.hostname}:3001`;
    const res = await fetch(`${backendUrl}/api/live-audit`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    const json = await res.json();
    if (!res.ok) {
      throw new Error(json.error || 'Denetim verisi alınamadı');
    }
    return json;
  }, []);

  const fetchAudit = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await loadAuditData();
      setData(json);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [loadAuditData]);

  useEffect(() => {
    let active = true;
    const run = async () => {
      try {
        const json = await loadAuditData();
        if (active) {
          setData(json);
          setError(null);
        }
      } catch (err) {
        if (active) setError(err.message);
      } finally {
        if (active) setLoading(false);
      }
    };
    run();
    const timer = setInterval(run, 60000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [loadAuditData]);

  if (loading && !data) {
    return (
      <div style={{ maxWidth: '1400px', margin: '0 auto', padding: '40px 20px', textAlign: 'center', color: 'var(--neon-cyan)' }}>
        <RefreshCw size={32} className="animate-pulse" style={{ marginBottom: '12px' }} />
        <div className="font-mono">Canlı sistem denetim verileri yükleniyor...</div>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div style={{ maxWidth: '900px', margin: '40px auto' }}>
        <div className="glass-panel" style={{ borderColor: 'var(--neon-yellow)', textAlign: 'center', padding: '36px' }}>
          <AlertTriangle size={40} style={{ color: 'var(--neon-yellow)', marginBottom: '12px' }} />
          <h2 style={{ margin: '0 0 10px 0', color: 'var(--text-light)' }}>Canlı Denetim Verisi Bekleniyor</h2>
          <p style={{ color: 'var(--text-muted)', marginBottom: '20px' }}>{error}</p>
          <div className="font-mono" style={{
            background: 'rgba(0,0,0,0.45)',
            padding: '12px 16px',
            borderRadius: '8px',
            color: 'var(--neon-green)',
            fontSize: '0.85rem',
            marginBottom: '20px'
          }}>
            pvenew:~# /usr/local/bin/golge-live-audit.py
          </div>
          <button
            onClick={fetchAudit}
            style={{
              background: 'rgba(0, 229, 200, 0.15)',
              color: 'var(--neon-cyan)',
              border: '1px solid var(--border-cyan)',
              padding: '10px 20px',
              borderRadius: '8px',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontWeight: 600
            }}
          >
            Tekrar Dene
          </button>
        </div>
      </div>
    );
  }

  const host = data?.host || {};
  const opnsense = data?.opnsense || {};
  const guests = data?.guests || [];
  const storages = data?.storages || [];
  const physicalDisks = data?.physical_disks || [];
  const backups = data?.backups || {};
  const schedules = data?.schedules || [];

  const handleCopyMarkdown = async () => {
    const lines = [
      `# GölgeSiber Canlı Sistem & Yedek Denetim Raporu`,
      `> **Tarih:** ${formatDate(data?.generated_at)} | **PVE:** ${host.pve_version || '-'} | **ZFS:** ${host.zfs_health || '-'}`,
      ``,
      `## VM & LXC Envanteri (${runningCount}/${guests.length} Aktif)`,
      `| ID | Tür | Servis | Durum | VLAN | IP | DNS | Kaynak | Storage | Update |`,
      `| :---: | :---: | :--- | :---: | :---: | :--- | :--- | :--- | :--- | :---: |`,
      ...guests.map(g => `| ${g.id} | ${g.type} | ${g.name} | ${g.status} | ${g.vlan} | ${g.ip} | ${g.dns} | ${g.cores}C/${g.memory_mb}M/${g.disk} | ${g.storage} | ${g.updates || 0} |`),
      ``,
      `## Depolama & Fiziksel Diskler`,
      ...storages.map(s => `- **${s.name}** (${s.type}): ${s.used_gb}/${s.total_gb} GB (%${s.used_pct})`),
      ...physicalDisks.map(d => `- **${d.name}** (${d.model}, ${d.size}): Sağlık \`${d.health}\`${d.temp_c !== null && d.temp_c !== undefined ? `, ${d.temp_c}°C` : ''}${d.life_left_pct !== null && d.life_left_pct !== undefined ? `, Kalan Ömür %${d.life_left_pct}` : ''}${d.tbw !== null && d.tbw !== undefined ? `, ${d.tbw} TBW` : ''}`),
      ``,
      `## Yedekleme Özeti`,
      `- **Ölü Yedek:** ${deadBackups.length === 0 ? 'Yok (Temiz)' : deadBackups.map(d => `VMID ${d.vmid}`).join(', ')}`,
      `- **Acil_Kurtarma_120G:** ${(backups.acil_kurtarma || []).length} dosya`
    ];
    const ok = await copyText(lines.join('\n'));
    if (ok) {
      setCopiedMd(true);
      setTimeout(() => setCopiedMd(false), 2200);
    }
  };

  const totalGuestUpdates = guests.reduce((acc, g) => acc + (g.updates || 0), 0);
  const totalUpdates = (host.pending_updates || 0) + totalGuestUpdates + (opnsense.update_available ? 1 : 0);
  const deadBackups = backups.dead_backups || [];
  const dnsWarnings = guests.filter(g => g.warnings && g.warnings.length > 0);
  const runningCount = guests.filter(g => g.status === 'running').length;
  const memPct = host.mem_total_mb ? Math.round((host.mem_used_mb / host.mem_total_mb) * 100) : 0;
  const zfsOk = (host.zfs_health || '').toLowerCase().includes('healthy');

  const filteredGuests = guests.filter(g => {
    if (filter === 'running') return g.status === 'running';
    if (filter === 'stopped') return g.status !== 'running';
    if (filter === 'updates') return (g.updates || 0) > 0;
    return true;
  });

  const formatDate = (iso) => {
    if (!iso) return '-';
    try {
      return new Date(iso).toLocaleString('tr-TR');
    } catch {
      return iso;
    }
  };

  return (
    <div style={{ maxWidth: '1440px', margin: '0 auto', paddingBottom: '40px' }}>
      {/* Üst Başlık */}
      <div style={{
        display: 'flex',
        flexWrap: 'wrap',
        justifyContent: 'space-between',
        alignItems: 'center',
        gap: '16px',
        marginBottom: '22px'
      }}>
        <div>
          <h1 style={{
            margin: 0,
            fontSize: '1.75rem',
            display: 'flex',
            alignItems: 'center',
            gap: '12px',
            color: 'var(--neon-cyan)'
          }}>
            <ShieldCheck size={28} />
            Canlı Sistem & Yedek Denetimi (NOC Audit)
          </h1>
          <div className="font-mono" style={{ color: 'var(--text-muted)', fontSize: '0.85rem', marginTop: '6px' }}>
            Son Tarama: <span style={{ color: 'var(--text-light)' }}>{formatDate(data?.generated_at)}</span>
            {' · '}Host: <span style={{ color: 'var(--neon-green)' }}>{host.hostname || 'pvenew'}</span>
            {' · '}{host.uptime || '-'}
          </div>
        </div>

        <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
          <button
            onClick={handleCopyMarkdown}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: copiedMd ? 'var(--neon-green)' : 'rgba(0, 255, 102, 0.12)',
              color: copiedMd ? 'var(--bg-dark)' : 'var(--neon-green)',
              border: '1px solid var(--border-green)',
              borderRadius: '10px',
              padding: '10px 16px',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontWeight: 600
            }}
            title="Nextcloud Collectives için güncel Markdown raporunu kopyala"
          >
            {copiedMd ? <Check size={16} /> : <Copy size={16} />}
            {copiedMd ? 'Markdown Kopyalandı!' : 'Collectives Raporu Kopyala'}
          </button>

          <button
            onClick={fetchAudit}
            disabled={loading}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '8px',
              background: 'rgba(0, 229, 200, 0.12)',
              color: 'var(--neon-cyan)',
              border: '1px solid var(--border-cyan)',
              borderRadius: '10px',
              padding: '10px 18px',
              cursor: 'pointer',
              fontFamily: 'inherit',
              fontWeight: 600
            }}
          >
            <RefreshCw size={16} className={loading ? 'animate-pulse' : ''} />
            {loading ? 'Yenileniyor...' : 'Yenile'}
          </button>
        </div>
      </div>

      {/* Kritik Uyarı Şeridi (Sadece sorun varsa görünür) */}
      {(deadBackups.length > 0 || dnsWarnings.length > 0 || !zfsOk || totalUpdates > 0) && (
        <div className="glass-panel" style={{
          marginBottom: '20px',
          borderColor: (deadBackups.length > 0 || !zfsOk || dnsWarnings.length > 0) ? 'var(--neon-red)' : 'var(--neon-yellow)',
          background: (deadBackups.length > 0 || !zfsOk) ? 'rgba(255, 68, 68, 0.08)' : 'rgba(255, 204, 0, 0.08)',
          display: 'flex',
          flexWrap: 'wrap',
          gap: '14px',
          alignItems: 'center'
        }}>
          <AlertTriangle size={22} style={{ color: (deadBackups.length > 0 || !zfsOk) ? 'var(--neon-red)' : 'var(--neon-yellow)' }} />
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '12px', fontSize: '0.92rem' }}>
            {!zfsOk && <span style={{ color: 'var(--neon-red)', fontWeight: 700 }}>ZFS UYARISI: {host.zfs_health}</span>}
            {deadBackups.length > 0 && (
              <span style={{ color: 'var(--neon-red)', fontWeight: 700 }}>
                {deadBackups.length} adet silinmiş makineye ait ÖLÜ YEDEK tespit edildi ({deadBackups.map(d => `VMID ${d.vmid}`).join(', ')})
              </span>
            )}
            {dnsWarnings.length > 0 && (
              <span style={{ color: 'var(--neon-yellow)', fontWeight: 600 }}>
                DNS Uyumsuzluğu: {dnsWarnings.map(g => `CT ${g.id} (${g.name})`).join(', ')}
              </span>
            )}
            {totalUpdates > 0 && (
              <span style={{ color: 'var(--neon-yellow)' }}>
                Bekleyen Güncelleme: <b>{totalUpdates}</b> paket (Host: {host.pending_updates || 0}, LXC: {totalGuestUpdates}{opnsense.update_available ? ', OPNsense: VAR' : ''})
              </span>
            )}
          </div>
        </div>
      )}

      {/* Özet KPI Kartları */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))',
        gap: '16px',
        marginBottom: '22px'
      }}>
        <div className="glass-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            <span>Proxmox VE & Kernel</span>
            <Cpu size={18} style={{ color: 'var(--neon-cyan)' }} />
          </div>
          <div className="font-mono" style={{ fontSize: '1.1rem', fontWeight: 700, color: 'var(--neon-green)', marginTop: '8px' }}>
            {host.kernel || '-'}
          </div>
          <div className="font-mono" style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '4px' }}>
            {(host.pve_version || '').split(' ')[0] || '-'} · RAM %{memPct} ({Math.round((host.mem_used_mb || 0) / 1024)}/{Math.round((host.mem_total_mb || 0) / 1024)} GB)
          </div>
        </div>

        <div className="glass-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            <span>OPNsense Firewall (VM 101)</span>
            <Network size={18} style={{ color: 'var(--neon-cyan)' }} />
          </div>
          <div className="font-mono" style={{ fontSize: '1.05rem', fontWeight: 700, color: 'var(--text-light)', marginTop: '8px' }}>
            {opnsense.version || '-'}
          </div>
          <div style={{ fontSize: '0.82rem', marginTop: '6px', color: opnsense.update_available ? 'var(--neon-yellow)' : 'var(--neon-green)' }}>
            {opnsense.update_available ? '⚠ Yeni sürüm mevcut' : '✓ Güncel'}
          </div>
        </div>

        <div className="glass-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            <span>Aktif Servisler & ZFS</span>
            <Server size={18} style={{ color: 'var(--neon-green)' }} />
          </div>
          <div className="font-mono" style={{ fontSize: '1.3rem', fontWeight: 700, color: 'var(--text-light)', marginTop: '6px' }}>
            {runningCount} <span style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>/ {guests.length} Servis</span>
          </div>
          <div style={{ fontSize: '0.82rem', marginTop: '4px', color: zfsOk ? 'var(--neon-green)' : 'var(--neon-red)' }}>
            ZFS: {host.zfs_health || '-'}
          </div>
        </div>

        <div className="glass-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--text-muted)', fontSize: '0.85rem' }}>
            <span>Güncelleme & Ölü Yedek</span>
            <Trash2 size={18} style={{ color: deadBackups.length > 0 ? 'var(--neon-red)' : 'var(--neon-green)' }} />
          </div>
          <div className="font-mono" style={{
            fontSize: '1.25rem',
            fontWeight: 700,
            color: totalUpdates > 0 ? 'var(--neon-yellow)' : 'var(--neon-green)',
            marginTop: '6px'
          }}>
            {totalUpdates === 0 ? 'Tümü Güncel' : `${totalUpdates} Paket`}
          </div>
          <div style={{ fontSize: '0.82rem', marginTop: '4px', color: deadBackups.length > 0 ? 'var(--neon-red)' : 'var(--neon-green)' }}>
            {deadBackups.length === 0 ? '✓ Ölü yedek yok' : `⚠ ${deadBackups.length} ölü yedek grubu`}
          </div>
        </div>
      </div>

      {/* Canlı İnteraktif VLAN Topoloji Haritası (Otomatik Üretilir) */}
      <div className="glass-panel" style={{ marginBottom: '22px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '8px' }}>
          <h2 style={{ margin: 0, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--neon-cyan)' }}>
            <Network size={20} /> Canlı VLAN Ağ Topolojisi (Otomatik Keşif)
          </h2>
          <span className="font-mono" style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>
            OPNsense Gateway (192.168.1.5) ➔ {Object.keys(guests.reduce((a, g) => ({ ...a, [g.vlan]: true }), {})).length} Ağ Segmenti
          </span>
        </div>

        {/* Kök Ağ Geçidi Düğümü */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', marginBottom: '16px' }}>
          <div style={{
            padding: '10px 20px',
            borderRadius: '10px',
            background: 'rgba(0, 229, 200, 0.08)',
            border: '1px solid var(--border-cyan)',
            display: 'inline-flex',
            alignItems: 'center',
            gap: '10px'
          }}>
            <span className="animate-pulse" style={{ width: '8px', height: '8px', borderRadius: '50%', background: 'var(--neon-green)' }} />
            <span style={{ fontWeight: 700, fontSize: '0.92rem' }}>OPNsense Çekirdek Firewall</span>
            <span className="font-mono" style={{ fontSize: '0.78rem', color: 'var(--neon-cyan)' }}>192.168.1.5 · {opnsense.version !== 'Bilinmiyor' ? opnsense.version : 'VM 101'}</span>
          </div>
          <div style={{ width: '1px', height: '18px', background: 'var(--border-cyan)' }} />
        </div>

        {/* VLAN Kolonları */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(230px, 1fr))', gap: '12px' }}>
          {(() => {
            const vlanMeta = {
              'VLAN 10': { label: 'VLAN 10 · MGMT', color: '#00e5c8', cidr: '10.10.10.0/24' },
              'VLAN 20': { label: 'VLAN 20 · WEB / DMZ', color: '#10b981', cidr: '10.20.20.0/24' },
              'VLAN 30': { label: 'VLAN 30 · CLOUD', color: '#3b82f6', cidr: '10.30.30.0/24' },
              'VLAN 40': { label: 'VLAN 40 · SEC / DNS', color: '#a855f7', cidr: '10.40.40.0/24' },
              'LAN/Trunk': { label: 'LAN / TRUNK', color: '#f59e0b', cidr: '192.168.1.0/24' }
            };
            const grouped = guests.reduce((acc, g) => {
              const key = g.vlan || 'Diğer';
              if (!acc[key]) acc[key] = [];
              acc[key].push(g);
              return acc;
            }, {});

            return Object.entries(grouped).map(([vKey, items]) => {
              const meta = vlanMeta[vKey] || { label: vKey, color: '#94a3b8', cidr: '-' };
              return (
                <div key={vKey} style={{
                  borderRadius: '10px',
                  border: '1px solid var(--border-subtle)',
                  borderTop: `2px solid ${meta.color}`,
                  background: 'rgba(255,255,255,0.02)',
                  padding: '12px'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
                    <span style={{ fontWeight: 700, fontSize: '0.82rem', color: meta.color }}>{meta.label}</span>
                    <span className="font-mono" style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>{meta.cidr}</span>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                    {items.map(g => {
                      const isRun = g.status === 'running';
                      const canOpen = g.ip && g.ip !== '-' && !g.ip.includes('.x');
                      const cleanIp = canOpen ? g.ip.split(' ')[0] : null;
                      return (
                        <a
                          key={g.id}
                          href={cleanIp ? `http://${cleanIp}` : undefined}
                          target={cleanIp ? '_blank' : undefined}
                          rel="noopener noreferrer"
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: '8px',
                            padding: '6px 8px',
                            borderRadius: '6px',
                            background: 'rgba(0,0,0,0.28)',
                            border: '1px solid rgba(255,255,255,0.05)',
                            textDecoration: 'none',
                            color: 'inherit',
                            fontSize: '0.78rem'
                          }}
                        >
                          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', minWidth: 0 }}>
                            <span style={{
                              width: '7px',
                              height: '7px',
                              borderRadius: '50%',
                              flexShrink: 0,
                              background: isRun ? 'var(--neon-green)' : 'var(--neon-red)'
                            }} />
                            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
                              {g.name}
                            </span>
                          </div>
                          <span className="font-mono" style={{ fontSize: '0.72rem', color: g.updates > 0 ? 'var(--neon-yellow)' : 'var(--text-muted)', flexShrink: 0 }}>
                            {cleanIp || `${g.type} ${g.id}`}
                          </span>
                        </a>
                      );
                    })}
                  </div>
                </div>
              );
            });
          })()}
        </div>
      </div>

      {/* Canlı VM & LXC Envanter Tablosu */}
      <div className="glass-panel" style={{ marginBottom: '22px' }}>
        <div style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: '12px',
          marginBottom: '16px'
        }}>
          <h2 style={{ margin: 0, fontSize: '1.15rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--neon-cyan)' }}>
            <Server size={20} /> Canlı VM & LXC Envanteri (IP / VLAN / DNS / Update)
          </h2>
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {[
              { key: 'all', label: `Tümü (${guests.length})` },
              { key: 'running', label: `Çalışan (${runningCount})` },
              { key: 'stopped', label: `Kapalı (${guests.length - runningCount})` },
              { key: 'updates', label: `Güncelleme (${guests.filter(g => g.updates > 0).length})` }
            ].map(tab => (
              <button
                key={tab.key}
                onClick={() => setFilter(tab.key)}
                style={{
                  background: filter === tab.key ? 'rgba(0, 255, 102, 0.16)' : 'rgba(255,255,255,0.04)',
                  color: filter === tab.key ? 'var(--neon-green)' : 'var(--text-muted)',
                  border: filter === tab.key ? '1px solid var(--border-green)' : '1px solid rgba(255,255,255,0.1)',
                  borderRadius: '8px',
                  padding: '6px 12px',
                  cursor: 'pointer',
                  fontFamily: 'inherit',
                  fontSize: '0.82rem',
                  fontWeight: 600
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.88rem' }}>
            <thead>
              <tr style={{ borderBottom: '1px solid rgba(0,229,200,0.25)', color: 'var(--text-muted)', textAlign: 'left' }}>
                <th style={{ padding: '10px 8px' }}>ID</th>
                <th style={{ padding: '10px 8px' }}>Tür</th>
                <th style={{ padding: '10px 8px' }}>Servis</th>
                <th style={{ padding: '10px 8px' }}>Durum</th>
                <th style={{ padding: '10px 8px' }}>VLAN</th>
                <th style={{ padding: '10px 8px' }}>IP Adresi</th>
                <th style={{ padding: '10px 8px' }}>DNS</th>
                <th style={{ padding: '10px 8px' }}>Kaynak</th>
                <th style={{ padding: '10px 8px' }}>Storage</th>
                <th style={{ padding: '10px 8px' }}>Update</th>
              </tr>
            </thead>
            <tbody>
              {filteredGuests.map(g => {
                const isRun = g.status === 'running';
                const hasWarn = g.warnings && g.warnings.length > 0;
                return (
                  <tr key={g.id} style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                    <td className="font-mono" style={{ padding: '10px 8px', fontWeight: 700, color: 'var(--neon-cyan)' }}>{g.id}</td>
                    <td className="font-mono" style={{ padding: '10px 8px', color: 'var(--text-muted)' }}>{g.type}</td>
                    <td style={{ padding: '10px 8px', fontWeight: 600 }}>
                      {g.name}
                      {hasWarn && (
                        <div style={{ fontSize: '0.75rem', color: 'var(--neon-yellow)', marginTop: '2px' }}>
                          ⚠ {g.warnings.join(', ')}
                        </div>
                      )}
                    </td>
                    <td style={{ padding: '10px 8px' }}>
                      <span style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        padding: '3px 9px',
                        borderRadius: '999px',
                        fontSize: '0.76rem',
                        fontWeight: 600,
                        background: isRun ? 'rgba(0,255,102,0.12)' : 'rgba(255,68,68,0.12)',
                        color: isRun ? 'var(--neon-green)' : 'var(--neon-red)'
                      }}>
                        {isRun ? <CheckCircle2 size={12} /> : <XCircle size={12} />}
                        {g.status}
                      </span>
                    </td>
                    <td className="font-mono" style={{ padding: '10px 8px' }}>{g.vlan}</td>
                    <td className="font-mono" style={{ padding: '10px 8px', color: 'var(--text-light)' }}>{g.ip}</td>
                    <td className="font-mono" style={{ padding: '10px 8px', color: hasWarn ? 'var(--neon-yellow)' : 'var(--text-muted)' }}>{g.dns}</td>
                    <td className="font-mono" style={{ padding: '10px 8px', color: 'var(--text-muted)' }}>
                      {g.cores}C / {g.memory_mb >= 1024 ? `${(g.memory_mb / 1024).toFixed(g.memory_mb % 1024 ? 1 : 0)}G` : `${g.memory_mb}M`} / {g.disk}
                    </td>
                    <td className="font-mono" style={{ padding: '10px 8px', color: 'var(--text-muted)' }}>{g.storage}</td>
                    <td className="font-mono" style={{ padding: '10px 8px' }}>
                      {g.updates > 0 ? (
                        <span style={{
                          background: 'rgba(255, 204, 0, 0.18)',
                          color: 'var(--neon-yellow)',
                          padding: '3px 8px',
                          borderRadius: '6px',
                          fontWeight: 700
                        }}>
                          {g.updates} paket
                        </span>
                      ) : (
                        <span style={{ color: 'var(--neon-green)' }}>✓</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Alt 2 Sütun: Depolama + Yedekleme & Takvim */}
      <div style={{
        display: 'grid',
        gridTemplateColumns: 'repeat(auto-fit, minmax(380px, 1fr))',
        gap: '20px'
      }}>
        {/* Depolama Havuzları */}
        <div className="glass-panel">
          <h2 style={{ margin: '0 0 16px 0', fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--neon-cyan)' }}>
            <HardDrive size={20} /> Depolama & ZFS Havuzları
          </h2>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {storages.map(st => {
              const barColor = st.used_pct >= 85 ? 'var(--neon-red)' : st.used_pct >= 70 ? 'var(--neon-yellow)' : 'var(--neon-green)';
              return (
                <div key={st.name}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.86rem', marginBottom: '5px' }}>
                    <span className="font-mono" style={{ fontWeight: 700 }}>{st.name} <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>({st.type})</span></span>
                    <span className="font-mono" style={{ color: barColor }}>{st.used_gb} / {st.total_gb} GB (%{st.used_pct})</span>
                  </div>
                  <div style={{ height: '8px', borderRadius: '999px', background: 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.min(st.used_pct, 100)}%`, height: '100%', background: barColor, borderRadius: '999px' }} />
                  </div>
                </div>
              );
            })}
          </div>

          {physicalDisks.length > 0 && (
            <>
              <h3 style={{ margin: '24px 0 12px 0', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--neon-cyan)' }}>
                <Thermometer size={18} /> Fiziksel Diskler & SMART SSD Ömrü
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {physicalDisks.map(d => {
                  const lifeColor = d.life_left_pct === null || d.life_left_pct === undefined
                    ? 'var(--text-muted)'
                    : d.life_left_pct <= 20 ? 'var(--neon-red)'
                      : d.life_left_pct <= 40 ? 'var(--neon-yellow)' : 'var(--neon-green)';
                  return (
                    <div key={d.name} className="font-mono" style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: 'rgba(255,255,255,0.03)',
                      border: d.health === 'FAILED' ? '1px solid var(--neon-red)' : '1px solid rgba(255,255,255,0.06)',
                      fontSize: '0.78rem'
                    }}>
                      <div style={{ minWidth: 0 }}>
                        <span style={{ color: 'var(--neon-cyan)', fontWeight: 700 }}>{d.name}</span>{' '}
                        <span style={{ color: 'var(--text-light)' }}>{d.model}</span>{' '}
                        <span style={{ color: 'var(--text-muted)' }}>({d.size})</span>
                      </div>
                      <div style={{ display: 'flex', gap: '10px', flexShrink: 0, alignItems: 'center' }}>
                        {d.temp_c !== null && d.temp_c !== undefined && (
                          <span style={{ color: d.temp_c >= 50 ? 'var(--neon-red)' : 'var(--text-light)' }}>{d.temp_c}°C</span>
                        )}
                        {d.life_left_pct !== null && d.life_left_pct !== undefined && (
                          <span style={{ color: lifeColor, fontWeight: 700 }}>Ömür %{d.life_left_pct}</span>
                        )}
                        {d.tbw !== null && d.tbw !== undefined && (
                          <span style={{ color: 'var(--text-muted)' }}>{d.tbw} TBW</span>
                        )}
                        <span style={{ color: d.health === 'PASSED' ? 'var(--neon-green)' : 'var(--neon-yellow)' }}>
                          {d.health === 'PASSED' ? '✓ OK' : d.health}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}

          <h3 style={{ margin: '24px 0 12px 0', fontSize: '1rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--neon-cyan)' }}>
            <Clock size={18} /> Akıllı Uyku & Yedekleme Takvimi
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {schedules.map((s, idx) => (
              <div key={idx} style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: '10px',
                padding: '8px 10px',
                borderRadius: '8px',
                background: 'rgba(255,255,255,0.03)',
                fontSize: '0.83rem'
              }}>
                <span style={{ color: 'var(--text-light)' }}>{s.name}</span>
                <span className="font-mono" style={{ color: 'var(--neon-cyan)', textAlign: 'right' }}>{s.time}</span>
              </div>
            ))}
          </div>
        </div>

        {/* PBS & Acil Kurtarma Yedekleri */}
        <div className="glass-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '14px' }}>
            <h2 style={{ margin: 0, fontSize: '1.1rem', display: 'flex', alignItems: 'center', gap: '8px', color: 'var(--neon-cyan)' }}>
              <Database size={20} /> PBS & Acil Kurtarma Yedekleri
            </h2>
            <span className="font-mono" style={{
              fontSize: '0.75rem',
              padding: '3px 8px',
              borderRadius: '6px',
              background: backups.pbs_online ? 'rgba(0,255,102,0.12)' : 'rgba(255,204,0,0.14)',
              color: backups.pbs_online ? 'var(--neon-green)' : 'var(--neon-yellow)'
            }}>
              {backups.pbs_online ? 'PBS Çevrimiçi' : 'PBS Uykuda (Son Önbellek)'}
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: '8px', marginBottom: '18px' }}>
            {(backups.pbs_groups || []).map(grp => (
              <div key={grp.vmid} style={{
                padding: '9px 11px',
                borderRadius: '8px',
                background: grp.is_live ? 'rgba(255,255,255,0.03)' : 'rgba(255,68,68,0.12)',
                border: grp.is_live ? '1px solid rgba(255,255,255,0.08)' : '1px solid var(--neon-red)'
              }}>
                <div className="font-mono" style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, fontSize: '0.85rem' }}>
                  <span style={{ color: grp.is_live ? 'var(--neon-cyan)' : 'var(--neon-red)' }}>VMID {grp.vmid}</span>
                  <span>{grp.count}x</span>
                </div>
                <div className="font-mono" style={{ fontSize: '0.75rem', color: grp.is_live ? 'var(--text-muted)' : 'var(--neon-red)', marginTop: '3px' }}>
                  {grp.raw_gb} GB {!grp.is_live && '· ÖLÜ!'}
                </div>
              </div>
            ))}
          </div>

          <h3 style={{ margin: '12px 0 10px 0', fontSize: '0.95rem', color: 'var(--neon-green)' }}>
            Acil_Kurtarma_120G (Offline DR — {(backups.acil_kurtarma || []).length} Dosya)
          </h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
            {(backups.acil_kurtarma || []).map((a, i) => (
              <div key={i} className="font-mono" style={{
                display: 'flex',
                justifyContent: 'space-between',
                gap: '8px',
                fontSize: '0.76rem',
                padding: '6px 9px',
                borderRadius: '6px',
                background: 'rgba(0,255,102,0.05)',
                color: 'var(--text-light)'
              }}>
                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.volid}</span>
                <span style={{ color: 'var(--neon-green)', flexShrink: 0 }}>{a.size_gb} GB</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default LiveAudit;
