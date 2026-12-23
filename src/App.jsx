import { useState, useEffect, lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Link, useLocation } from 'react-router-dom';
import { Terminal, Hexagon, Settings, LogOut, Network, FileText, ShieldCheck, Clapperboard, Cpu, Briefcase } from 'lucide-react';
import Home from './pages/Home';
import Login from './pages/Login';
import SpotlightSearch from './components/SpotlightSearch';
import DynamicBackground from './components/DynamicBackground';
import TopCommandBar from './components/TopCommandBar';
import QuickNotesDrawer from './components/QuickNotesDrawer';
import MiniIpamModal from './components/MiniIpamModal';
import './index.css';

const Admin = lazy(() => import('./pages/Admin'));
const LiveAudit = lazy(() => import('./pages/LiveAudit'));
const SocialStudio = lazy(() => import('./pages/SocialStudio'));
const AntigravityVault = lazy(() => import('./pages/AntigravityVault'));
const CareerRadar = lazy(() => import('./pages/CareerRadar'));

const Sidebar = ({ handleLogout, userRole, onOpenIpam, onOpenQuickNotes }) => {
  const location = useLocation();
  
  return (
    <div className="sidebar" style={{
      width: '80px',
      height: '100vh',
      position: 'fixed',
      left: 0,
      top: 0,
      background: 'rgba(6, 13, 31, 0.94)',
      borderRight: '1px solid var(--border-cyan)',
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      paddingTop: '20px',
      zIndex: 1000
    }}>
      <div className="sidebar-logo" style={{ color: 'var(--neon-cyan)', marginBottom: '35px' }}>
        <Hexagon size={32} />
      </div>
      
      <div className="sidebar-nav" style={{ display: 'flex', flexDirection: 'column', gap: '16px', width: '100%', alignItems: 'center' }}>
        {/* Ana Sayfa / Sunucular */}
        <Link 
          to="/" 
          style={{
            color: location.pathname === '/' ? 'var(--neon-green)' : 'var(--text-muted)',
            textDecoration: 'none',
            padding: '12px',
            borderRadius: '12px',
            background: location.pathname === '/' ? 'rgba(0, 255, 102, 0.1)' : 'transparent',
            border: location.pathname === '/' ? '1px solid var(--border-green)' : '1px solid transparent',
            transition: 'all 0.3s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }} 
          title="Sunucular & Servisler"
        >
          <Terminal size={24} />
        </Link>

        {/* Canlı Sistem & Yedek Denetimi (NOC Audit) */}
        <Link 
          to="/audit" 
          style={{
            color: location.pathname === '/audit' ? 'var(--neon-cyan)' : 'var(--text-muted)',
            textDecoration: 'none',
            padding: '12px',
            borderRadius: '12px',
            background: location.pathname === '/audit' ? 'rgba(0, 229, 200, 0.12)' : 'transparent',
            border: location.pathname === '/audit' ? '1px solid var(--border-cyan)' : '1px solid transparent',
            transition: 'all 0.3s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }} 
          title="Canlı Sistem & Yedek Denetimi (NOC Audit)"
        >
          <ShieldCheck size={24} />
        </Link>

        {/* Sosyal Stüdyo — 7/24 Otopilot & Medya Kasası */}
        <Link 
          to="/social-studio" 
          style={{
            color: location.pathname === '/social-studio' ? 'var(--neon-cyan)' : 'var(--text-muted)',
            textDecoration: 'none',
            padding: '12px',
            borderRadius: '12px',
            background: location.pathname === '/social-studio' ? 'rgba(0, 229, 200, 0.12)' : 'transparent',
            border: location.pathname === '/social-studio' ? '1px solid var(--border-cyan)' : '1px solid transparent',
            transition: 'all 0.3s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }} 
          title="Sosyal Stüdyo (YouTube, Instagram, Medya Kasası)"
        >
          <Clapperboard size={24} />
        </Link>

        {/* Antigravity Kara Kutu (Black Box Vault) */}
        <Link 
          to="/antigravity-vault" 
          style={{
            color: location.pathname === '/antigravity-vault' ? 'var(--neon-green)' : 'var(--text-muted)',
            textDecoration: 'none',
            padding: '12px',
            borderRadius: '12px',
            background: location.pathname === '/antigravity-vault' ? 'rgba(16, 185, 129, 0.12)' : 'transparent',
            border: location.pathname === '/antigravity-vault' ? '1px solid var(--border-green)' : '1px solid transparent',
            transition: 'all 0.3s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }} 
          title="Antigravity Kara Kutu (Yedek & Kurtarma)"
        >
          <Cpu size={24} />
        </Link>

        {/* Kariyer & İş Radarı (Global + DACH + Türkiye) */}
        <Link 
          to="/career-radar" 
          style={{
            color: location.pathname === '/career-radar' ? 'var(--neon-cyan)' : 'var(--text-muted)',
            textDecoration: 'none',
            padding: '12px',
            borderRadius: '12px',
            background: location.pathname === '/career-radar' ? 'rgba(0, 229, 200, 0.12)' : 'transparent',
            border: location.pathname === '/career-radar' ? '1px solid var(--border-cyan)' : '1px solid transparent',
            transition: 'all 0.3s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }} 
          title="Kariyer & İş Radarı (Dünya + Türkiye)"
        >
          <Briefcase size={24} />
        </Link>

        {/* Subnet IPAM Butonu */}
        <div 
          onClick={onOpenIpam}
          style={{
            color: 'var(--text-muted)',
            padding: '12px',
            borderRadius: '12px',
            cursor: 'pointer',
            transition: 'all 0.3s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          onMouseEnter={e => {
            e.currentTarget.style.color = 'var(--neon-cyan)';
            e.currentTarget.style.background = 'rgba(0, 229, 200, 0.1)';
            e.currentTarget.style.border = '1px solid var(--border-cyan)';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.color = 'var(--text-muted)';
            e.currentTarget.style.background = 'transparent';
            e.currentTarget.style.border = '1px solid transparent';
          }}
          title="Subnet IP Adres Defteri (Mini IPAM)"
        >
          <Network size={24} />
        </div>

        {/* Hızlı Notlar Butonu */}
        <div 
          onClick={onOpenQuickNotes}
          style={{
            color: 'var(--text-muted)',
            padding: '12px',
            borderRadius: '12px',
            cursor: 'pointer',
            transition: 'all 0.3s ease',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center'
          }}
          onMouseEnter={e => {
            e.currentTarget.style.color = 'var(--neon-green)';
            e.currentTarget.style.background = 'rgba(0, 255, 102, 0.1)';
            e.currentTarget.style.border = '1px solid var(--border-green)';
          }}
          onMouseLeave={e => {
            e.currentTarget.style.color = 'var(--text-muted)';
            e.currentTarget.style.background = 'transparent';
            e.currentTarget.style.border = '1px solid transparent';
          }}
          title="Hızlı Not Defteri (Scratchpad)"
        >
          <FileText size={24} />
        </div>
      </div>

      <div className="sidebar-bottom" style={{ marginTop: 'auto', marginBottom: '20px', borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '20px', display: 'flex', flexDirection: 'column', gap: '16px', alignItems: 'center' }}>
        {userRole === 'admin' && (
          <Link to="/admin" style={{
              color: location.pathname === '/admin' ? 'var(--neon-green)' : 'var(--text-muted)',
              padding: '12px',
              borderRadius: '12px',
              background: location.pathname === '/admin' ? 'rgba(0, 255, 102, 0.1)' : 'transparent',
              border: location.pathname === '/admin' ? '1px solid var(--border-green)' : '1px solid transparent',
              transition: 'all 0.3s ease'
          }} title="Admin Panel">
            <Settings size={24} />
          </Link>
        )}
        <div style={{ cursor: 'pointer', padding: '12px', color: 'var(--neon-red)' }} title="Çıkış Yap" onClick={handleLogout}>
          <LogOut size={24} />
        </div>
      </div>
    </div>
  );
};

const App = () => {
  const [auth, setAuth] = useState(() => {
    const token = localStorage.getItem('golgeToken');
    const userStr = localStorage.getItem('golgeUser');
    if (token && userStr) {
      try {
        return { token, user: JSON.parse(userStr) };
      } catch {
        localStorage.removeItem('golgeToken');
        localStorage.removeItem('golgeUser');
      }
    }
    return null;
  });
  const [isSpotlightOpen, setIsSpotlightOpen] = useState(false);
  const [isIpamOpen, setIsIpamOpen] = useState(false);
  const [isQuickNotesOpen, setIsQuickNotesOpen] = useState(false);
  const [links, setLinks] = useState([]);
  const [preferences, setPreferences] = useState({ theme: 'dark', dynamicBackground: true, hackerQuotes: true });
  
  function handleLogout() {
    localStorage.removeItem('golgeToken');
    localStorage.removeItem('golgeUser');
    setAuth(null);
  }

  useEffect(() => {
    if (!auth?.token) return;
    const token = auth.token;
    const backendUrl = `http://${window.location.hostname}:3001`;
    
    // Fetch preferences and links for global components
    fetch(`${backendUrl}/api/preferences`, { headers: { 'Authorization': `Bearer ${token}` }})
      .then(res => {
        if (!res.ok) throw new Error('Token geçersiz');
        return res.json();
      })
      .then(data => {
        if (data && !data.error) setPreferences(prev => ({ ...prev, ...data }));
      }).catch(() => { handleLogout(); });
      
    fetch(`${backendUrl}/api/links`, { headers: { 'Authorization': `Bearer ${token}` }})
      .then(res => {
        if (!res.ok) throw new Error('Token geçersiz');
        return res.json();
      })
      .then(data => {
        if (Array.isArray(data)) setLinks(data);
      }).catch(() => { handleLogout(); });
  }, [auth?.token]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      // CTRL+K or CMD+K
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsSpotlightOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  if (!auth) {
    return <Login onLogin={(data) => setAuth({ token: data.token, user: { username: data.username, role: data.role } })} />;
  }

  return (
    <Router>
      <DynamicBackground preferences={preferences} />
      <SpotlightSearch 
        isOpen={isSpotlightOpen} 
        onClose={() => setIsSpotlightOpen(false)} 
        links={links} 
        theme={preferences.theme} 
      />
      {/* Global IPAM Modal */}
      <MiniIpamModal 
        isOpen={isIpamOpen} 
        onClose={() => setIsIpamOpen(false)} 
        links={links} 
      />
      {/* Global Quick Notes Drawer */}
      <QuickNotesDrawer 
        isOpen={isQuickNotesOpen} 
        onClose={() => setIsQuickNotesOpen(false)} 
      />
      <div style={{ display: 'flex', minHeight: '100vh' }}>
        <Sidebar 
          handleLogout={handleLogout} 
          userRole={auth.user.role} 
          onOpenIpam={() => setIsIpamOpen(true)}
          onOpenQuickNotes={() => setIsQuickNotesOpen(true)}
        />
        <div className="main-shell" style={{ marginLeft: '80px', flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <TopCommandBar
            linksCount={links.length}
            onOpenSpotlight={() => setIsSpotlightOpen(true)}
          />
          <div className="main-content" style={{ flex: 1, padding: '24px' }}>
            <Suspense fallback={<div className="font-mono" style={{ padding: '40px', textAlign: 'center', color: 'var(--neon-cyan)' }}>Modül yükleniyor...</div>}>
              <Routes>
                <Route path="/" element={<Home />} />
                <Route path="/audit" element={<LiveAudit />} />
                <Route path="/social-studio" element={<SocialStudio />} />
                <Route path="/antigravity-vault" element={<AntigravityVault />} />
                <Route path="/career-radar" element={<CareerRadar />} />
                {auth.user.role === 'admin' && (
                  <Route path="/admin" element={<Admin />} />
                )}
              </Routes>
            </Suspense>
          </div>
        </div>
      </div>
    </Router>
  );
}

export default App;
