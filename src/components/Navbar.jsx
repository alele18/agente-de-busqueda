import React from 'react';
import { Search, FolderKanban, Inbox, Settings, Activity } from 'lucide-react';

export default function Navbar({ activeTab, setActiveTab, inboxCount }) {
  return (
    <header className="navbar">
      <div className="brand">
        <div className="brand-icon">
          <Activity size={20} />
        </div>
        <span>Agente DocIA</span>
      </div>

      <nav className="nav-links">
        <button
          className={`nav-item ${activeTab === 'home' ? 'active' : ''}`}
          onClick={() => setActiveTab('home')}
        >
          <Search size={18} />
          <span>Búsqueda IA</span>
        </button>

        <button
          className={`nav-item ${activeTab === 'explorer' ? 'active' : ''}`}
          onClick={() => setActiveTab('explorer')}
        >
          <FolderKanban size={18} />
          <span>Explorador</span>
        </button>

        <button
          className={`nav-item ${activeTab === 'inbox' ? 'active' : ''}`}
          onClick={() => setActiveTab('inbox')}
        >
          <Inbox size={18} />
          <span>Inbox</span>
          {inboxCount > 0 && <span className="nav-badge">{inboxCount}</span>}
        </button>

        <button
          className={`nav-item ${activeTab === 'settings' ? 'active' : ''}`}
          onClick={() => setActiveTab('settings')}
        >
          <Settings size={18} />
          <span>Configuración</span>
        </button>
      </nav>
    </header>
  );
}
