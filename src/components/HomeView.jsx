import React, { useState, useEffect } from 'react';
import {
  Search,
  Sparkles,
  FolderOpen,
  ExternalLink,
  CheckCircle2,
  Folder,
  Upload,
  ArrowRightLeft,
  Eye,
  Cpu,
  AlertCircle,
  MoreHorizontal,
  MapPin,
  X
} from 'lucide-react';
import { getFormatLabel } from '../utils/fileUpload';

function getFormatVisualMeta(name = '', extension = '') {
  const label = getFormatLabel(name, extension);
  const ext = (extension || (name.includes('.') ? '.' + name.split('.').pop() : '')).toLowerCase();
  if (ext === '.pdf') return { label, bg: '#dc2626', accent: 'var(--bg-muted)', isPdf: true };
  if (['.doc', '.docx', '.odt', '.rtf'].includes(ext)) return { label, bg: '#23386d', accent: 'var(--bg-muted)', isWord: true };
  if (['.xls', '.xlsx', '.csv', '.ods'].includes(ext)) return { label, bg: '#15803d', accent: 'var(--bg-muted)' };
  if (['.ppt', '.pptx', '.odp'].includes(ext)) return { label, bg: '#c2410c', accent: 'var(--bg-muted)' };
  if (['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.svg'].includes(ext)) return { label, bg: '#3372b7', accent: 'var(--bg-muted)', isImage: true };
  return { label, bg: '#23386d', accent: 'var(--bg-muted)' };
}

function formatFileSize(bytes = 0) {
  if (!bytes || bytes <= 0) return null;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function DocumentCardPreview({ cite, onOpenPreview }) {
  const [previewData, setPreviewData] = useState(null);
  const meta = getFormatVisualMeta(cite.name, cite.extension);

  useEffect(() => {
    let cancelled = false;
    if (!cite?.localPath) return;

    fetch(`/api/file/preview?path=${encodeURIComponent(cite.localPath)}`)
      .then(r => (r.ok ? r.json() : null))
      .then(data => {
        if (!cancelled && data) setPreviewData(data);
      })
      .catch(() => { });

    return () => {
      cancelled = true;
    };
  }, [cite?.localPath]);

  const rawUrl = cite?.localPath ? `/api/file/raw?path=${encodeURIComponent(cite.localPath)}` : '';
  const cleanPreviewLine = (line) => String(line || '').replace(/<\/?w:[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  const fallbackLines = (cite.previewExcerpt || cite.snippet || '')
    .split(/\r?\n+/)
    .map(cleanPreviewLine)
    .filter(Boolean);
  const displayLines = previewData?.lines?.length > 0
    ? previewData.lines.map(cleanPreviewLine).filter(Boolean)
    : fallbackLines;

  return (
    <div
      onClick={() => onOpenPreview(cite, previewData)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenPreview(cite, previewData);
        }
      }}
      title="Clic para ampliar vista previa del documento"
      style={{
        position: 'relative',
        height: '154px',
        background: 'var(--bg-muted)',
        border: '1px solid var(--border-light)',
        borderRadius: '12px',
        overflow: 'hidden',
        cursor: 'pointer',
        marginBottom: '10px'
      }}
    >
      {meta.isImage && rawUrl ? (
        <img
          src={rawUrl}
          alt={cite.name}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : meta.isPdf && rawUrl ? (
        <div style={{ width: '100%', height: '100%', position: 'relative', background: '#fff' }}>
          <iframe
            src={`${rawUrl}#toolbar=0&navpanes=0&scrollbar=0&view=FitH`}
            title={`Vista previa ${cite.name}`}
            style={{
              width: '100%',
              height: '220px',
              border: 'none',
              pointerEvents: 'none',
              display: 'block',
              background: '#fff'
            }}
          />
          <div style={{
            position: 'absolute',
            inset: 0,
            background: 'linear-gradient(to bottom, transparent 62%, rgba(255,255,255,0.9) 100%)'
          }} />
        </div>
      ) : (
        <div style={{
          margin: '10px 14px 0 14px',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border-light)',
          borderBottom: 'none',
          borderRadius: '8px 8px 0 0',
          padding: '12px 14px',
          height: 'calc(100% - 10px)',
          boxShadow: 'var(--shadow-sm)',
          overflow: 'hidden',
          position: 'relative'
        }}>
          {/* Encabezado simulado de hoja + posible logo embebido en .docx */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '6px', borderBottom: '1px solid var(--border-subtle)', paddingBottom: '5px' }}>
            {previewData?.imageDataUrl && (
              <img
                src={previewData.imageDataUrl}
                alt="Encabezado"
                style={{ maxHeight: '28px', maxWidth: '72px', objectFit: 'contain', flexShrink: 0 }}
              />
            )}
            <div style={{
              fontSize: '0.73rem',
              fontWeight: '700',
              color: 'var(--text-main)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              flex: 1,
              minWidth: 0
            }}>
              {displayLines[0] || cite.name}
            </div>
          </div>

          <div style={{ fontSize: '0.67rem', lineHeight: '1.42', color: 'var(--text-muted)', minWidth: 0 }}>
            {(displayLines.slice(1).length > 0 ? displayLines.slice(1, 7) : [cite.snippet || 'Documento listo para previsualizar.']).map((ln, i) => (
              <div key={i} style={{ marginBottom: '3px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {ln}
              </div>
            ))}
          </div>

          <div style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: '32px',
            background: 'linear-gradient(to bottom, transparent, var(--bg-surface))'
          }} />
        </div>
      )}
    </div>
  );
}

function renderInlineFormatting(line) {
  const parts = [];
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let lastIdx = 0;
  let match;
  let key = 0;

  while ((match = regex.exec(line)) !== null) {
    if (match.index > lastIdx) {
      parts.push(line.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={key++}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={key++}>{token.slice(1, -1)}</em>);
    }
    lastIdx = match.index + token.length;
  }

  if (lastIdx < line.length) {
    parts.push(line.slice(lastIdx));
  }
  return parts;
}

function FormattedSynthesis({ text }) {
  if (!text) return null;
  const lines = text.split(/\r?\n/);

  return (
    <div className="agent-synthesis" style={{ whiteSpace: 'normal', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
      {lines.map((line, idx) => {
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} style={{ height: '8px' }} />;
        }
        if (trimmed.startsWith('>')) {
          return (
            <blockquote
              key={idx}
              style={{
                background: 'var(--soft-blue)',
                borderLeft: '3px solid var(--primary-blue)',
                padding: '8px 12px',
                borderRadius: '0 6px 6px 0',
                margin: '6px 0',
                color: 'var(--accent-text)',
                fontStyle: 'italic'
              }}
            >
              {renderInlineFormatting(trimmed.replace(/^>\s*/, ''))}
            </blockquote>
          );
        }
        return (
          <p key={idx} style={{ margin: '3px 0' }}>
            {renderInlineFormatting(line)}
          </p>
        );
      })}
    </div>
  );
}

export default function HomeView({
  folders = [],
  totalDocsCount = 0,
  indexingStatus = null,
  scanSystemFolders = true,
  aiTokenStats = null,
  onEnablePcScan,
  onSearchQuery,
  agentResponse,
  loading,
  onOpenFile,
  onRevealFolder,
  onMoveDocument,
  onGoToExplorer,
  feedbackMsg
}) {
  const [query, setQuery] = useState('');
  const [scopeMode, setScopeMode] = useState('all'); // 'all' | 'folder' | '__INBOX__'
  const [selectedFolderTarget, setSelectedFolderTarget] = useState('');
  const [showAllCitations, setShowAllCitations] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState({});
  const [visibleFolderPaths, setVisibleFolderPaths] = useState({});

  const [movingCite, setMovingCite] = useState(null);
  const [moveTargetMode, setMoveTargetMode] = useState('existing');
  const [moveExistingFolder, setMoveExistingFolder] = useState('');
  const [moveNewFolderName, setMoveNewFolderName] = useState('');

  const [previewModal, setPreviewModal] = useState(null); // { cite, data, loading }
  const [summaryModal, setSummaryModal] = useState(null); // { cite, loading, summary, engineLabel, error }

  const handleOpenSummaryModal = async (cite) => {
    setSummaryModal({
      cite,
      loading: true,
      summary: '',
      engineLabel: 'IA Local (Offline)',
      error: ''
    });

    try {
      const res = await fetch('/api/document/summary', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          documentId: cite.documentId,
          filePath: cite.localPath
        })
      });
      const rawText = await res.text();
      let data = null;
      try {
        data = rawText ? JSON.parse(rawText) : null;
      } catch {
        data = null;
      }

      if (!data) {
        throw new Error('El servidor en segundo plano necesita reiniciarse. Cierra la app por completo y vuelve a abrirla.');
      }

      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Error ${res.status}`);
      }
      setSummaryModal({
        cite,
        loading: false,
        summary: data.summary,
        engineLabel: data.engineLabel || 'IA Local (Offline)',
        error: ''
      });
    } catch (err) {
      setSummaryModal({
        cite,
        loading: false,
        summary: '',
        engineLabel: 'IA Local (Offline)',
        error: err.message || 'No se pudo generar el resumen del documento.'
      });
    }
  };

  const getAiEngineBadgeInfo = (resp) => {
    if (!resp) return { label: 'IA Local', isGemini: false, detail: 'Offline' };
    if (resp.usedGemini) {
      return {
        label: resp.engineUsed === 'gemini-only' ? 'Solo Gemini' : 'API de Gemini',
        isGemini: true,
        detail: resp.geminiModel ? `Modelo ${resp.geminiModel}` : 'Búsqueda en la nube'
      };
    }
    if (resp.engineUsed === 'none-enabled') {
      return { label: 'IA desactivada', isGemini: false, detail: 'Activa IA Local o Gemini en Configuración' };
    }
    if (resp.engineUsed === 'local-folder') {
      return { label: 'IA Local', isGemini: false, detail: 'Búsqueda de carpeta' };
    }
    if (resp.engineUsed === 'local-neural') {
      return { label: 'IA Local', isGemini: false, detail: 'Semántica + Léxica (Offline)' };
    }
    return { label: 'IA Local', isGemini: false, detail: 'Motor Local (Offline)' };
  };

  const handleOpenPreviewModal = async (cite, cachedData = null) => {
    setPreviewModal({ cite, data: cachedData, loading: !cachedData });
    if (!cachedData && cite?.localPath) {
      try {
        const res = await fetch(`/api/file/preview?path=${encodeURIComponent(cite.localPath)}`);
        const data = res.ok ? await res.json() : null;
        setPreviewModal({ cite, data, loading: false });
      } catch {
        setPreviewModal({ cite, data: null, loading: false });
      }
    }
  };

  const getEffectiveFolder = () => {
    if (scopeMode === 'all') return 'all';
    if (scopeMode === '__INBOX__') return '__INBOX__';
    if (selectedFolderTarget && folders.some(f => f.name === selectedFolderTarget)) {
      return selectedFolderTarget;
    }
    return folders[0]?.name || '';
  };

  const handleScopeModeChange = (mode) => {
    setScopeMode(mode);
    if (mode === 'folder') {
      const stillValid = folders.some(f => f.name === selectedFolderTarget);
      if (!stillValid) {
        setSelectedFolderTarget(folders[0]?.name || '');
      }
    }
  };

  const canSearchCurrentFolder = scopeMode !== 'folder' || Boolean(getEffectiveFolder());

  const handleSubmit = (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    if (!canSearchCurrentFolder) return;
    setShowAllCitations(false);
    setExpandedFolders({});
    setVisibleFolderPaths({});
    const effective = getEffectiveFolder();
    onSearchQuery(query.trim(), effective, scopeMode !== 'folder', 'auto');
  };

  const handleFormatScopeChoice = (choice) => {
    const activeQuery = (agentResponse?.query || query || '').trim();
    if (!activeQuery || !canSearchCurrentFolder) return;
    setShowAllCitations(false);
    const effective = getEffectiveFolder();
    onSearchQuery(activeQuery, effective, scopeMode !== 'folder', choice);
  };

  const openMoveModal = (cite) => {
    setMovingCite(cite);
    const otherFolder = folders.find(f => f.name !== cite.folder)?.name || (folders[0]?.name || '');
    setMoveTargetMode(otherFolder ? 'existing' : 'new');
    setMoveExistingFolder(otherFolder);
    setMoveNewFolderName('');
  };

  const handleConfirmMove = async (e) => {
    e.preventDefault();
    if (!movingCite || !onMoveDocument) return;
    const targetFolder = moveTargetMode === 'new' ? moveNewFolderName.trim() : moveExistingFolder;
    if (!targetFolder) return;

    await onMoveDocument(movingCite.documentId, movingCite.localPath, targetFolder, movingCite.name);
    setMovingCite(null);
    if (query.trim() && canSearchCurrentFolder) {
      onSearchQuery(query.trim(), getEffectiveFolder(), scopeMode !== 'folder', 'auto');
    }
  };

  const folderResultsList = agentResponse?.folderResults || [];
  const isFolderResult = agentResponse?.resultKind === 'folder' && folderResultsList.length > 0;
  const citationsList = agentResponse?.citations || [];
  const displayedCitations = showAllCitations ? citationsList : citationsList.slice(0, 12);
  const activeEngineInfo = getAiEngineBadgeInfo(agentResponse);
  const activeFound = Boolean(agentResponse && !agentResponse.error && (agentResponse.totalFound > 0 || citationsList.length > 0 || folderResultsList.length > 0));

  return (
    <div className="home-view gemini-home-shell">
      <div className="agent-card-gemini">
        {/* Cabecera minimalista estilo Gemini */}
        <div className="agent-header-gemini">
          <div className="agent-brand-gemini">
            <div className="agent-avatar-gemini" aria-hidden="true" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <h1 className="agent-title-gemini">
                Búsqueda <span>· Agente IA</span>
              </h1>
              <p className="agent-subtitle-gemini">
                Consulta en lenguaje natural sobre las carpetas de la app y el PC ({totalDocsCount} archivo(s) indexados)
              </p>
            </div>
          </div>

          {indexingStatus?.inProgress && (
            <span className="gemini-tag purple">
              Indexando PC ({indexingStatus.scannedFiles || 0} archivos)...
            </span>
          )}
        </div>

        {/* Barra de búsqueda minimalista */}
        <form onSubmit={handleSubmit} className="search-container-gemini">
          <span className="search-icon-gemini" aria-hidden="true">
            <Search size={18} />
          </span>
          <input
            type="text"
            placeholder="Describe el archivo que buscas (.doc, .docx, .pdf, .xls, .txt...)..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <button
            type="submit"
            className="search-button-gemini"
            disabled={loading || !canSearchCurrentFolder}
          >
            <span>{loading ? 'Buscando...' : 'Buscar'}</span>
            <Sparkles size={16} />
          </button>
        </form>

        {/* Controles de ámbito y acceso rápido a carpetas */}
        <div className="gemini-filters-bar">
          <div className="gemini-filter-group">
            <Folder size={15} color="var(--primary-accent)" />
            <span>Ámbito:</span>
            <select
              value={scopeMode}
              onChange={(e) => handleScopeModeChange(e.target.value)}
              className="gemini-select"
            >
              <option value="all">Todo el sistema</option>
              <option value="folder">De una carpeta</option>
              <option value="__INBOX__">Inbox</option>
            </select>

            {scopeMode === 'folder' && (
              folders.length > 0 ? (
                <select
                  value={getEffectiveFolder()}
                  onChange={(e) => setSelectedFolderTarget(e.target.value)}
                  className="gemini-select gemini-select-accent"
                >
                  {folders.map(f => (
                    <option key={f.name} value={f.name}>
                      {f.name} ({f.count})
                    </option>
                  ))}
                </select>
              ) : (
                <span className="gemini-tag" style={{ background: 'var(--amber-bg)', borderColor: 'var(--amber-border)', color: 'var(--amber-text)' }}>
                  No hay carpetas creadas todavía
                </span>
              )
            )}
          </div>

          {onGoToExplorer && (
            <button
              type="button"
              className="gemini-soft-pill-btn"
              onClick={onGoToExplorer}
            >
              <Upload size={14} />
              <span>Subir y Organizar Carpetas</span>
            </button>
          )}
        </div>

        {scopeMode === 'all' && scanSystemFolders === false && (
          <div style={{
            marginBottom: '16px',
            padding: '10px 14px',
            background: 'var(--amber-bg)',
            border: '1px solid var(--amber-border)',
            borderRadius: '1rem',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: '10px',
            color: 'var(--amber-text)',
            fontSize: '0.86rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: '1 1 240px' }}>
              <AlertCircle size={16} style={{ flexShrink: 0 }} />
              <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                La búsqueda automática en todo el PC está desactivada (solo se consulta en {totalDocsCount} archivo(s) de la app).
              </span>
            </div>
            {onEnablePcScan && (
              <button
                type="button"
                className="btn-primary"
                style={{ fontSize: '0.8rem', padding: '6px 13px', borderRadius: '999px', flexShrink: 0 }}
                onClick={onEnablePcScan}
              >
                Activar búsqueda en todo el PC
              </button>
            )}
          </div>
        )}

        {feedbackMsg && (
          <div style={{
            marginBottom: '16px',
            padding: '10px 14px',
            background: 'var(--soft-blue)',
            border: '1px solid var(--border-blue)',
            borderRadius: '1rem',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            color: 'var(--accent-text)',
            fontSize: '0.88rem'
          }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
            <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{feedbackMsg}</span>
          </div>
        )}

        {/* Animación orbital estilo Gemini mientras busca */}
        {loading && (
          <div className="search-animation active" aria-live="polite">
            <div className="pulse-orbit">
              <div className="orbit-ring ring-1" />
              <div className="orbit-ring ring-2" />
              <div className="orbit-ring ring-3" />
              <div className="core" />
            </div>
            <div className="loading-text">
              <span>Consultando documentos</span>
              <span className="dot-flash">
                <span />
                <span />
                <span />
              </span>
            </div>
          </div>
        )}

        {/* Sección de resultados limpia dentro de la tarjeta Gemini */}
        {!loading && agentResponse && (
          <div className="results-section-gemini">
            <div className="results-header-gemini">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: '1 1 220px' }}>
                {activeFound ? (
                  <CheckCircle2 size={22} color="#10b981" style={{ flexShrink: 0 }} />
                ) : (
                  <AlertCircle size={22} color="#f59e0b" style={{ flexShrink: 0 }} />
                )}
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div className="results-status-title">
                    {activeFound
                      ? (isFolderResult
                        ? (folderResultsList.length === 1 ? 'Carpeta encontrada' : 'Carpetas encontradas')
                        : 'Información encontrada')
                      : 'No se encontró información coincidente'}
                  </div>
                  <div className="results-status-query">
                    Consulta: &ldquo;{agentResponse.query}&rdquo;
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span
                  className={`ai-engine-dot ${activeEngineInfo.isGemini ? 'gemini' : 'local'}`}
                  title={`${activeEngineInfo.label} · ${activeEngineInfo.detail}`}
                  aria-label={`${activeEngineInfo.label} · ${activeEngineInfo.detail}`}
                />
                {agentResponse.usedGemini ? (
                  <span
                    className="gemini-tag"
                    title="Tokens consumidos en esta búsqueda con Gemini"
                  >
                    <Sparkles size={12} />
                    <span>{(agentResponse.tokenUsage?.totalTokens ?? 0).toLocaleString()} tokens</span>
                  </span>
                ) : (
                  <span
                    className="gemini-tag slate"
                    title="Búsqueda procesada localmente sin consumo de API externa"
                  >
                    <span>0 tokens</span>
                  </span>
                )}
                {activeFound && (
                  <span className="result-count-gemini">
                    {isFolderResult
                      ? `${folderResultsList.length} carpeta${folderResultsList.length === 1 ? '' : 's'}`
                      : `${citationsList.length} archivo${citationsList.length === 1 ? '' : 's'}`}
                  </span>
                )}
              </div>
            </div>

            {agentResponse.usedGemini && agentResponse.tokenUsage && (() => {
              const u = agentResponse.tokenUsage;
              const stats = agentResponse.tokenStats || aiTokenStats || {};
              const ctxMax = u.contextWindowTokens || stats.contextWindowTokens || 1048576;
              const pctUsed = Math.min(100, ((u.totalTokens || 0) / ctxMax) * 100);
              return (
                <div style={{
                  marginBottom: '1.1rem',
                  padding: '10px 14px',
                  background: 'var(--bg-muted)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '14px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: '8px 14px',
                  fontSize: '0.79rem',
                  color: 'var(--text-muted)'
                }}>
                  <div style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                    <strong style={{ color: 'var(--text-main)' }}>Consumo Gemini:</strong>{' '}
                    {(u.inputTokens || 0).toLocaleString()} entrada · {(u.outputTokens || 0).toLocaleString()} salida
                    {u.thoughtTokens > 0 ? ` · ${u.thoughtTokens.toLocaleString()} pensamiento` : ''}
                    {' '}= <strong style={{ color: 'var(--accent-text)' }}>{(u.totalTokens || 0).toLocaleString()} tokens</strong>
                    {typeof stats.todayTokens === 'number' && (
                      <span> · Hoy: <strong>{stats.todayTokens.toLocaleString()}</strong></span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', minWidth: 0 }}>
                    <span>
                      Ventana: {(u.totalTokens || 0).toLocaleString()} / {ctxMax.toLocaleString()} ({pctUsed < 0.01 && (u.totalTokens || 0) > 0 ? '<0.01' : pctUsed.toFixed(2)}%)
                    </span>
                    <a
                      href="https://aistudio.google.com/rate-limit"
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: 'var(--accent-text)', fontWeight: '600', textDecoration: 'underline' }}
                      title="Google Gemini API no devuelve tu saldo restante vía API; consúltalo en Google AI Studio"
                    >
                      Ver cuota disponible
                    </a>
                  </div>
                </div>
              );
            })()}

            {agentResponse.formatClarification && (
              <div className="gemini-clarification-bar">
                <div style={{ fontSize: '0.84rem', color: 'var(--text-main)' }}>
                  <strong>Formato detectado ({agentResponse.formatClarification.detectedFormatLabel}):</strong>{' '}
                  ¿Deseas buscar solo en archivos <strong>{agentResponse.formatClarification.detectedFormatLabel}</strong> o incluir también otros formatos?
                </div>
                <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    className={agentResponse.formatClarification.selectedScope === 'only_detected' ? 'btn-primary' : 'btn-secondary'}
                    style={{ fontSize: '0.78rem', padding: '6px 12px', borderRadius: '999px' }}
                    disabled={loading}
                    onClick={() => handleFormatScopeChoice('only_detected')}
                  >
                    Solo {agentResponse.formatClarification.detectedFormatLabel}
                  </button>
                  <button
                    type="button"
                    className={agentResponse.formatClarification.selectedScope === 'all_formats' ? 'btn-primary' : 'btn-secondary'}
                    style={{ fontSize: '0.78rem', padding: '6px 12px', borderRadius: '999px' }}
                    disabled={loading}
                    onClick={() => handleFormatScopeChoice('all_formats')}
                  >
                    {agentResponse.formatClarification.otherFormatsCount > 0
                      ? `Incluir otros formatos (+${agentResponse.formatClarification.otherFormatsCount})`
                      : 'Incluir otros formatos'}
                  </button>
                </div>
              </div>
            )}

            {!activeFound ? (
              <div style={{
                background: 'var(--bg-muted)',
                border: '1px solid var(--border-light)',
                borderRadius: '1.25rem',
                padding: '18px',
                color: 'var(--text-main)',
                fontSize: '0.9rem',
                overflowWrap: 'anywhere',
                wordBreak: 'break-word'
              }}>
                <FormattedSynthesis text={agentResponse.synthesis} />
              </div>
            ) : isFolderResult ? (
              <div className="citations-grid-gemini" style={{ gridTemplateColumns: folderResultsList.length === 1 ? '1fr' : undefined }}>
                {folderResultsList.map((folderItem) => {
                  const isExpanded = Boolean(expandedFolders[folderItem.id]);
                  const isPathVisible = Boolean(visibleFolderPaths[folderItem.id]);
                  return (
                    <div key={folderItem.id} className="doc-item-gemini">
                      <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                        <div style={{
                          width: '46px',
                          height: '46px',
                          borderRadius: '14px',
                          background: 'var(--primary-gradient)',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                          boxShadow: 'var(--shadow-btn)'
                        }}>
                          <Folder size={22} />
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: '700', fontSize: '1.04rem', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {folderItem.name}
                          </div>
                          <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '4px' }}>
                            <span className="gemini-tag">
                              {folderItem.isSystem ? 'Carpeta en PC' : 'Carpeta de la app'}
                            </span>
                            <span className="gemini-tag slate">
                              {folderItem.fileCount} archivo{folderItem.fileCount === 1 ? '' : 's'}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="citation-actions citation-actions-single-row">
                        <button
                          type="button"
                          className="btn-primary"
                          style={{ fontSize: '0.76rem', padding: '6px 11px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}
                          onClick={() => onOpenFile(folderItem.path)}
                          title="Abrir esta carpeta en el Explorador de Windows"
                        >
                          <FolderOpen size={13} />
                          <span>Abrir carpeta</span>
                        </button>

                        {folderItem.fileCount > 0 && (
                          <button
                            type="button"
                            className="btn-soft"
                            style={{ fontSize: '0.76rem', padding: '6px 11px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}
                            onClick={() => setExpandedFolders(prev => ({ ...prev, [folderItem.id]: !prev[folderItem.id] }))}
                          >
                            <Eye size={13} />
                            <span>{isExpanded ? 'Ocultar' : `Ver archivos (${folderItem.fileCount})`}</span>
                          </button>
                        )}

                        {folderItem.path && (
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ fontSize: '0.76rem', padding: '6px 11px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}
                            onClick={() => setVisibleFolderPaths(prev => ({ ...prev, [folderItem.id]: !prev[folderItem.id] }))}
                            title={isPathVisible ? 'Ocultar ubicación en disco' : 'Mostrar ubicación completa en el PC'}
                          >
                            <MapPin size={13} />
                            <span>{isPathVisible ? 'Ocultar ruta' : 'Ver ruta'}</span>
                          </button>
                        )}

                        {!folderItem.isSystem && onGoToExplorer && (
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ fontSize: '0.76rem', padding: '6px 11px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}
                            onClick={onGoToExplorer}
                          >
                            <Folder size={13} />
                            <span>Explorador</span>
                          </button>
                        )}
                      </div>

                      {folderItem.path && isPathVisible && (
                        <div className="citation-path" title={folderItem.path}>
                          {folderItem.path}
                        </div>
                      )}

                      {isExpanded && folderItem.files && folderItem.files.length > 0 && (
                        <div style={{
                          marginTop: '6px',
                          paddingTop: '10px',
                          borderTop: '1px solid var(--border-subtle)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '8px'
                        }}>
                          {folderItem.files.map((cite, fIdx) => (
                            <div
                              key={cite.documentId || fIdx}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                gap: '10px',
                                padding: '8px 10px',
                                background: 'var(--bg-muted)',
                                border: '1px solid var(--border-light)',
                                borderRadius: '0.85rem',
                                flexWrap: 'wrap'
                              }}
                            >
                              <div
                                onClick={() => handleOpenPreviewModal(cite)}
                                role="button"
                                tabIndex={0}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    handleOpenPreviewModal(cite);
                                  }
                                }}
                                title="Clic para ver vista previa del documento"
                                style={{ minWidth: 0, flex: 1, cursor: 'pointer' }}
                              >
                                <div style={{ fontWeight: '600', fontSize: '0.86rem', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                                  {cite.name}
                                </div>
                              </div>
                              <div style={{ display: 'flex', gap: '6px', flexShrink: 0, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  className="btn-primary"
                                  style={{ fontSize: '0.75rem', padding: '5px 10px', borderRadius: '999px' }}
                                  onClick={() => onOpenFile(cite.localPath)}
                                >
                                  <ExternalLink size={12} />
                                  <span>Ver documento</span>
                                </button>
                                <button
                                  type="button"
                                  className="btn-soft"
                                  style={{ fontSize: '0.75rem', padding: '5px 9px', borderRadius: '999px' }}
                                  onClick={() => handleOpenSummaryModal(cite)}
                                  title="Resumen generado por IA"
                                  aria-label="Resumen generado por IA"
                                >
                                  <MoreHorizontal size={14} />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div>
                <div className="citations-grid-gemini">
                  {displayedCitations.map((cite, index) => {
                    const fmtMeta = getFormatVisualMeta(cite.name, cite.extension);
                    return (
                      <div key={index} className="doc-item-gemini">
                        <div style={{ minWidth: 0 }}>
                          <DocumentCardPreview cite={cite} onOpenPreview={handleOpenPreviewModal} />

                          <div
                            onClick={() => handleOpenPreviewModal(cite)}
                            role="button"
                            tabIndex={0}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleOpenPreviewModal(cite);
                              }
                            }}
                            title="Clic para abrir vista previa del documento"
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: '10px',
                              background: fmtMeta.accent,
                              border: '1px solid var(--border-light)',
                              borderRadius: '0.9rem',
                              padding: '8px 10px',
                              cursor: 'pointer'
                            }}
                          >
                            <div style={{
                              minWidth: '36px',
                              height: '36px',
                              borderRadius: '10px',
                              background: fmtMeta.bg,
                              color: '#fff',
                              fontWeight: '700',
                              fontSize: '0.68rem',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              padding: '0 4px',
                              flexShrink: 0,
                              letterSpacing: '0.02em'
                            }}>
                              {fmtMeta.label}
                            </div>
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontWeight: '600', fontSize: '0.92rem', color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={cite.name}>
                                {cite.name}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="citation-actions citation-actions-single-row">
                          <button
                            className="btn-primary"
                            style={{ fontSize: '0.74rem', padding: '6px 10px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}
                            onClick={() => onOpenFile(cite.localPath)}
                            title="Abrir documento con la aplicación predeterminada"
                          >
                            <ExternalLink size={12} />
                            <span>Ver doc</span>
                          </button>

                          <button
                            className="btn-secondary"
                            style={{ fontSize: '0.74rem', padding: '6px 10px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}
                            onClick={() => onRevealFolder(cite.localPath)}
                            title="Abrir la carpeta en el Explorador de Archivos"
                          >
                            <FolderOpen size={12} />
                            <span>Carpeta</span>
                          </button>

                          {onMoveDocument && (
                            <button
                              className="btn-secondary"
                              style={{ fontSize: '0.74rem', padding: '6px 10px', borderRadius: '999px', whiteSpace: 'nowrap', flexShrink: 0 }}
                              onClick={() => openMoveModal(cite)}
                              title="Mover este documento a otra carpeta"
                            >
                              <ArrowRightLeft size={12} />
                              <span>Mover</span>
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn-soft"
                            style={{ fontSize: '0.74rem', padding: '6px 9px', borderRadius: '999px', marginLeft: 'auto', flexShrink: 0 }}
                            onClick={() => handleOpenSummaryModal(cite)}
                            title="Ver resumen del documento generado por IA"
                            aria-label="Ver resumen del documento generado por IA"
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {citationsList.length > 12 && !showAllCitations && (
                  <div style={{ textAlign: 'center', marginTop: '16px' }}>
                    <button
                      type="button"
                      className="gemini-soft-pill-btn"
                      onClick={() => setShowAllCitations(true)}
                    >
                      Mostrar los {citationsList.length} archivos encontrados
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {summaryModal && (
        <div className="modal-overlay" onClick={() => setSummaryModal(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '640px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                <Sparkles size={20} color="var(--primary-accent)" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <h3 className="modal-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`Resumen IA: ${summaryModal.cite.name}`}>
                    Resumen IA: {summaryModal.cite.name}
                  </h3>
                </div>
              </div>
              <button onClick={() => setSummaryModal(null)} style={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                <X size={20} />
              </button>
            </div>

            {summaryModal.loading ? (
              <div className="search-animation active" style={{ padding: '1.5rem 0 2rem 0' }}>
                <div className="pulse-orbit" style={{ width: '96px', height: '96px' }}>
                  <div className="orbit-ring ring-1" />
                  <div className="orbit-ring ring-2" />
                  <div className="orbit-ring ring-3" />
                  <div className="core" style={{ width: '20px', height: '20px' }} />
                </div>
                <div className="loading-text">
                  <span>Generando resumen local</span>
                  <span className="dot-flash">
                    <span /><span /><span />
                  </span>
                </div>
              </div>
            ) : summaryModal.error ? (
              <div style={{
                padding: '14px 16px',
                borderRadius: '12px',
                background: 'var(--danger-bg)',
                border: '1px solid var(--danger-border)',
                color: 'var(--danger-text)',
                fontSize: '0.9rem',
                overflowWrap: 'anywhere',
                wordBreak: 'break-word'
              }}>
                {summaryModal.error}
              </div>
            ) : (
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '14px', flexWrap: 'wrap' }}>
                  <span className="gemini-tag green">
                    <Cpu size={13} style={{ flexShrink: 0 }} />
                    <span>{summaryModal.engineLabel}</span>
                  </span>
                </div>

                <div style={{
                  background: 'var(--bg-muted)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '14px',
                  padding: '16px 18px',
                  color: 'var(--text-main)',
                  fontSize: '0.92rem',
                  maxWidth: '100%',
                  overflowX: 'hidden',
                  overflowWrap: 'anywhere',
                  wordBreak: 'break-word'
                }}>
                  <FormattedSynthesis text={summaryModal.summary} />
                </div>
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', marginTop: '18px' }}>
              <button type="button" className="btn-secondary" onClick={() => setSummaryModal(null)}>
                Cerrar
              </button>
              <button
                type="button"
                className="btn-primary"
                onClick={() => onOpenFile(summaryModal.cite.localPath)}
              >
                <ExternalLink size={15} />
                <span>Ver documento</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {previewModal && (
        <div className="modal-overlay" onClick={() => setPreviewModal(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '820px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0, flex: 1 }}>
                <Eye size={20} color="var(--primary-accent)" style={{ flexShrink: 0 }} />
                <h3 className="modal-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`Vista Previa: ${previewModal.cite.name}`}>
                  Vista Previa: {previewModal.cite.name}
                </h3>
              </div>
              <button onClick={() => setPreviewModal(null)} style={{ color: 'var(--text-muted)', flexShrink: 0 }}>
                <X size={20} />
              </button>
            </div>

            {previewModal.loading ? (
              <div style={{ padding: '40px', textAlign: 'center', color: 'var(--text-muted)' }}>
                Cargando vista previa del documento...
              </div>
            ) : (() => {
              const meta = getFormatVisualMeta(previewModal.cite.name, previewModal.cite.extension);
              const rawUrl = `/api/file/raw?path=${encodeURIComponent(previewModal.cite.localPath)}`;

              if (meta.isImage) {
                return (
                  <div style={{ textAlign: 'center', background: 'var(--bg-muted)', padding: '16px', borderRadius: '10px', border: '1px solid var(--border-light)' }}>
                    <img src={rawUrl} alt={previewModal.cite.name} style={{ maxWidth: '100%', maxHeight: '62vh', borderRadius: '8px' }} />
                  </div>
                );
              }

              if (meta.isPdf) {
                return (
                  <iframe
                    src={rawUrl}
                    title={previewModal.cite.name}
                    style={{ width: '100%', height: '65vh', border: '1px solid var(--border-light)', borderRadius: '10px', background: '#fff' }}
                  />
                );
              }

              const fullText = previewModal.data?.fullTextPreview || previewModal.cite.previewExcerpt || previewModal.cite.snippet || 'Sin contenido de texto disponible.';
              return (
                <div style={{
                  background: 'var(--bg-muted)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '10px',
                  padding: '22px 26px',
                  maxHeight: '62vh',
                  overflowY: 'auto',
                  boxShadow: 'inset 0 1px 3px rgba(15, 23, 42, 0.04)'
                }}>
                  {previewModal.data?.imageDataUrl && (
                    <div style={{ marginBottom: '14px', paddingBottom: '10px', borderBottom: '1px solid var(--border-subtle)' }}>
                      <img src={previewModal.data.imageDataUrl} alt="Encabezado del documento" style={{ maxHeight: '72px', objectFit: 'contain' }} />
                    </div>
                  )}
                  <pre style={{
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                    wordBreak: 'break-word',
                    fontFamily: 'inherit',
                    fontSize: '0.9rem',
                    lineHeight: '1.65',
                    color: 'var(--text-main)',
                    margin: 0
                  }}>
                    {fullText}
                  </pre>
                </div>
              );
            })()}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '16px', gap: '8px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', overflowWrap: 'anywhere', wordBreak: 'break-all', flex: '1 1 220px', minWidth: 0 }}>
                {previewModal.cite.localPath}
              </span>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button type="button" className="btn-secondary" onClick={() => onRevealFolder(previewModal.cite.localPath)}>
                  <FolderOpen size={15} />
                  <span>Abrir carpeta</span>
                </button>
                <button type="button" className="btn-primary" onClick={() => onOpenFile(previewModal.cite.localPath)}>
                  <ExternalLink size={15} />
                  <span>Abrir en Windows</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {movingCite && (
        <div className="modal-overlay" onClick={() => setMovingCite(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ArrowRightLeft size={18} color="var(--primary-accent)" />
                <h3 className="modal-title">Mover de Carpeta</h3>
              </div>
              <button onClick={() => setMovingCite(null)} style={{ color: 'var(--text-muted)' }}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleConfirmMove}>
              <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', marginBottom: '14px', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                Documento: <strong style={{ color: 'var(--text-main)' }}>{movingCite.name}</strong>
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '18px' }}>
                {folders.length > 0 && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer', color: 'var(--text-main)' }}>
                    <input
                      type="radio"
                      name="homeMoveTargetMode"
                      checked={moveTargetMode === 'existing'}
                      onChange={() => setMoveTargetMode('existing')}
                    />
                    <span>Carpeta existente</span>
                  </label>
                )}

                {moveTargetMode === 'existing' && folders.length > 0 && (
                  <select
                    value={moveExistingFolder}
                    onChange={(e) => setMoveExistingFolder(e.target.value)}
                    className="apple-input"
                  >
                    {folders.map(f => (
                      <option key={f.name} value={f.name}>{f.name}</option>
                    ))}
                  </select>
                )}

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer', color: 'var(--text-main)' }}>
                  <input
                    type="radio"
                    name="homeMoveTargetMode"
                    checked={moveTargetMode === 'new'}
                    onChange={() => setMoveTargetMode('new')}
                  />
                  <span>Crear / asignar nueva carpeta</span>
                </label>

                {moveTargetMode === 'new' && (
                  <input
                    type="text"
                    placeholder="Nombre de la nueva carpeta..."
                    value={moveNewFolderName}
                    onChange={(e) => setMoveNewFolderName(e.target.value)}
                    className="apple-input"
                    autoFocus
                  />
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-secondary" onClick={() => setMovingCite(null)}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={moveTargetMode === 'new' && !moveNewFolderName.trim()}
                >
                  Mover Documento
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
