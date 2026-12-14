import React, { useState, useEffect } from 'react';
import {
  History,
  RotateCcw,
  Download,
  RefreshCw,
  CheckCircle2,
  HardDrive,
  FolderPlus,
  Trash2,
  Folder,
  FileText,
  Inbox,
  ChevronDown,
  ChevronUp,
  Copy,
  Check,
  Cpu,
  Key,
  Eye,
  EyeOff,
  Sparkles,
  Sun,
  Moon,
  Archive,
  FolderOpen,
  FileSpreadsheet
} from 'lucide-react';

function getFileNameFromPath(fullPath = '') {
  const parts = String(fullPath).split(/[/\\]+/).filter(Boolean);
  return parts[parts.length - 1] || fullPath;
}

function getFolderNameFromPath(fullPath = '') {
  const parts = String(fullPath).split(/[/\\]+/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 2] : 'Raíz';
}

function formatBytes(bytes = 0) {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function SettingsView({
  status,
  theme = 'light',
  onChangeTheme,
  auditLog = [],
  onUndoOperation,
  onExportBackup,
  onDownloadBackup,
  onRevealFolder,
  onExportCsv,
  onReindex,
  onUpdateSystemFolders,
  onUpdateAiSettings,
  onPrepareLocalAi,
  onTestGemini,
  feedbackMsg
}) {
  const [newMonitoredPath, setNewMonitoredPath] = useState('');
  const [showDetectedPaths, setShowDetectedPaths] = useState(false);
  const [copiedDataDir, setCopiedDataDir] = useState(false);
  const [geminiKeyInput, setGeminiKeyInput] = useState('');
  const [showGeminiKey, setShowGeminiKey] = useState(false);
  const [geminiModelInput, setGeminiModelInput] = useState(status?.aiStatus?.geminiModel || 'gemini-4-hydrogen');
  const [preparingLocalAi, setPreparingLocalAi] = useState(false);
  const [testingGemini, setTestingGemini] = useState(false);
  const [geminiTestResult, setGeminiTestResult] = useState(null);
  const [creatingBackup, setCreatingBackup] = useState(false);

  const aiStatus = status?.aiStatus || {};
  const localSemanticInfo = aiStatus.localSemantic || {};
  const lastBackup = status?.lastBackup || null;

  useEffect(() => {
    if (aiStatus.geminiModel) {
      setGeminiModelInput(aiStatus.geminiModel);
    }
  }, [aiStatus.geminiModel]);

  const handleAddFolder = (e) => {
    e.preventDefault();
    if (!newMonitoredPath.trim() || !onUpdateSystemFolders) return;
    onUpdateSystemFolders({ addFolder: newMonitoredPath.trim() });
    setNewMonitoredPath('');
  };

  const handleCopyDataDir = async () => {
    if (!status?.dataDir) return;
    try {
      await navigator.clipboard?.writeText(status.dataDir);
      setCopiedDataDir(true);
      setTimeout(() => setCopiedDataDir(false), 2000);
    } catch {
      // Ignorar si no hay acceso al portapapeles
    }
  };

  const handleRunBackup = async () => {
    if (!onExportBackup || creatingBackup) return;
    setCreatingBackup(true);
    try {
      await onExportBackup();
    } finally {
      setCreatingBackup(false);
    }
  };

  const customFolders = status?.monitoredFolders || [];
  const activeSystemCount = (status?.activeSystemFolders || []).length;

  return (
    <div className="apple-settings-shell">
      <div className="apple-settings-header">
        <div style={{ minWidth: 0 }}>
          <h2 className="apple-settings-title">Configuración</h2>
          <p className="apple-settings-subtitle">
            Apariencia, copias de seguridad comprimidas, carpetas del PC e inteligencia híbrida.
          </p>
        </div>
      </div>

      {feedbackMsg && (
        <div style={{
          marginBottom: '20px',
          padding: '12px 16px',
          background: 'var(--soft-blue)',
          border: '1px solid var(--border-blue)',
          borderRadius: '14px',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          color: 'var(--accent-text)',
          fontSize: '0.9rem'
        }}>
          <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
          <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{feedbackMsg}</span>
        </div>
      )}

      {/* Métricas rápidas estilo Apple */}
      <div className="apple-stats-grid">
        <div className="apple-stat-tile">
          <div className="apple-stat-icon">
            <Folder size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '1.3rem', fontWeight: '700', color: 'var(--text-main)', lineHeight: 1.1 }}>
              {status?.foldersCount || 0}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Tus carpetas</div>
          </div>
        </div>

        <div className="apple-stat-tile">
          <div className="apple-stat-icon">
            <FileText size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '1.3rem', fontWeight: '700', color: 'var(--text-main)', lineHeight: 1.1 }}>
              {status?.documentCount || 0}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Docs organizados</div>
          </div>
        </div>

        <div className="apple-stat-tile">
          <div className="apple-stat-icon">
            <HardDrive size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '1.3rem', fontWeight: '700', color: 'var(--text-main)', lineHeight: 1.1 }}>
              {status?.systemCount || 0}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Archivos del PC</div>
          </div>
        </div>

        <div className="apple-stat-tile">
          <div className="apple-stat-icon">
            <Inbox size={18} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontSize: '1.3rem', fontWeight: '700', color: 'var(--text-main)', lineHeight: 1.1 }}>
              {status?.inboxCount || 0}
            </div>
            <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>Pendientes en Inbox</div>
          </div>
        </div>
      </div>

      {/* 1. Apariencia */}
      <section className="apple-section">
        <div className="apple-section-label">Apariencia</div>
        <div className="apple-group">
          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon">
                {theme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="apple-row-title">Aspecto de la aplicación</div>
                <div className="apple-row-desc">
                  Alterna entre Modo Claro y Modo Oscuro manteniendo el diseño azul oscuro institucional.
                </div>
              </div>
            </div>

            <div className="apple-segmented" role="group" aria-label="Selector de tema">
              <button
                type="button"
                className={`apple-segmented-btn ${theme !== 'dark' ? 'active' : ''}`}
                onClick={() => onChangeTheme && onChangeTheme('light')}
                aria-pressed={theme !== 'dark'}
              >
                <Sun size={14} />
                <span>Claro</span>
              </button>
              <button
                type="button"
                className={`apple-segmented-btn ${theme === 'dark' ? 'active' : ''}`}
                onClick={() => onChangeTheme && onChangeTheme('dark')}
                aria-pressed={theme === 'dark'}
              >
                <Moon size={14} />
                <span>Oscuro</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Copias de Seguridad Comprimidas */}
      <section className="apple-section">
        <div className="apple-section-label">Copias de Seguridad y Exportación</div>
        <div className="apple-group">
          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon">
                <Archive size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="apple-row-title">Crear respaldo comprimido (.zip)</div>
                <div className="apple-row-desc">
                  Empaqueta en un solo archivo .zip todos tus documentos organizados, el Inbox y el historial completo de movimientos.
                </div>
              </div>
            </div>

            <button
              type="button"
              className="btn-primary"
              onClick={handleRunBackup}
              disabled={creatingBackup}
              style={{ flexShrink: 0 }}
            >
              <Archive size={16} />
              <span>{creatingBackup ? 'Comprimiendo...' : 'Crear respaldo (.zip)'}</span>
            </button>
          </div>

          {lastBackup && (
            <div className="apple-row" style={{ background: 'var(--bg-muted)' }}>
              <div className="apple-row-left">
                <div className="apple-row-icon soft">
                  <CheckCircle2 size={17} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="apple-row-title" style={{ fontSize: '0.88rem' }}>
                    Último respaldo: {lastBackup.fileName}
                  </div>
                  <div className="apple-row-desc">
                    {lastBackup.date ? new Date(lastBackup.date).toLocaleString() : 'Reciente'}
                    {lastBackup.archivedFilesCount !== undefined ? ` · ${lastBackup.archivedFilesCount} archivo(s)` : ''}
                    {lastBackup.historyCount !== undefined ? ` · ${lastBackup.historyCount} movimiento(s)` : ''}
                    {lastBackup.zipSizeBytes ? ` · ${formatBytes(lastBackup.zipSizeBytes)}` : ''}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {onDownloadBackup && lastBackup.format === 'zip' && (
                  <button
                    type="button"
                    className="btn-soft"
                    style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                    onClick={() => onDownloadBackup(lastBackup.fileName)}
                  >
                    <Download size={14} />
                    <span>Descargar .zip</span>
                  </button>
                )}
                {onRevealFolder && lastBackup.path && (
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                    onClick={() => onRevealFolder(lastBackup.path)}
                  >
                    <FolderOpen size={14} />
                    <span>Abrir carpeta</span>
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon soft">
                <FileSpreadsheet size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div className="apple-row-title">Listado en Excel (.csv)</div>
                <div className="apple-row-desc">
                  Descarga una hoja de cálculo con rutas, carpetas, formatos y tamaños de tus documentos.
                </div>
              </div>
            </div>

            <button type="button" className="btn-secondary" onClick={onExportCsv} style={{ flexShrink: 0 }}>
              <Download size={15} />
              <span>Descargar CSV</span>
            </button>
          </div>

          {(status?.dataDir || status?.workspaceDir) && (
            <div className="apple-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '6px', padding: '12px 18px' }}>
              {status?.workspaceDir && (
                <div style={{ fontSize: '0.79rem', color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={status.workspaceDir}>
                  Carpetas de la app: <strong style={{ color: 'var(--text-main)' }}>{status.workspaceDir}</strong>
                </div>
              )}
              {status?.dataDir && (
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', minWidth: 0 }}>
                  <span style={{ fontSize: '0.79rem', color: 'var(--text-muted)', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={status.dataDir}>
                    Datos, índice y respaldos: {status.dataDir}
                  </span>
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '4px 8px', fontSize: '0.76rem', flexShrink: 0 }}
                    onClick={handleCopyDataDir}
                    title="Copiar ubicación de datos"
                  >
                    {copiedDataDir ? <Check size={13} color="#16a34a" /> : <Copy size={13} />}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* 3. Búsqueda en tu PC */}
      <section className="apple-section">
        <div className="apple-section-label">Búsqueda en tu PC</div>
        <div className="apple-group">
          {onUpdateSystemFolders && (
            <div className="apple-row">
              <div className="apple-row-left">
                <div className="apple-row-icon">
                  <HardDrive size={17} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="apple-row-title">Buscar automáticamente en todo mi PC</div>
                  <div className="apple-row-desc">
                    Indexa Escritorio, Documentos, Descargas y discos locales de forma portátil.
                  </div>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={Boolean(status?.scanSystemFolders)}
                className={`apple-switch ${status?.scanSystemFolders ? 'checked' : ''}`}
                onClick={() => onUpdateSystemFolders({ scanSystemFolders: !status?.scanSystemFolders })}
                title="Activar o desactivar búsqueda automática en el PC"
              >
                <span className="apple-switch-knob" />
              </button>
            </div>
          )}

          {status?.indexingStatus?.inProgress && (
            <div className="apple-row" style={{ background: 'var(--amber-bg)', color: 'var(--amber-text)', fontSize: '0.84rem' }}>
              <span>
                Actualizando índice del PC: <strong>{status.indexingStatus.scannedFiles}</strong> archivos detectados...
              </span>
            </div>
          )}

          {onUpdateSystemFolders && (!status?.scanSystemFolders || customFolders.length > 0) && (
            <div className="apple-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {!status?.scanSystemFolders
                  ? 'Con la búsqueda automática apagada, indica las carpetas exactas que quieres indexar:'
                  : 'Carpetas personalizadas adicionales:'}
              </div>
              <form onSubmit={handleAddFolder} style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <input
                  type="text"
                  className="apple-input"
                  placeholder="Agregar carpeta específica (ej. D:\Trabajos)"
                  value={newMonitoredPath}
                  onChange={(e) => setNewMonitoredPath(e.target.value)}
                  style={{ flex: '1 1 240px', height: '38px' }}
                />
                <button type="submit" className="btn-primary" style={{ padding: '8px 14px', flexShrink: 0, height: '38px' }} disabled={!newMonitoredPath.trim()}>
                  <FolderPlus size={16} />
                  <span>Agregar</span>
                </button>
              </form>

              {customFolders.length > 0 && (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                  {customFolders.map((dir) => (
                    <span
                      key={dir}
                      className="badge"
                      style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', padding: '4px 10px', maxWidth: '100%' }}
                    >
                      <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-all' }}>{dir}</span>
                      <button
                        type="button"
                        onClick={() => onUpdateSystemFolders({ removeFolder: dir })}
                        title="Quitar carpeta"
                        style={{ color: 'var(--danger-text)', display: 'inline-flex', flexShrink: 0 }}
                      >
                        <Trash2 size={13} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="apple-row">
            <button
              type="button"
              className="btn-soft"
              style={{ padding: '7px 14px', fontSize: '0.84rem' }}
              onClick={onReindex}
            >
              <RefreshCw size={14} />
              <span>Actualizar archivos ahora</span>
            </button>

            {activeSystemCount > 0 && (
              <button
                type="button"
                onClick={() => setShowDetectedPaths((prev) => !prev)}
                style={{ fontSize: '0.82rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
              >
                <span>{activeSystemCount} ubicación(es) conectadas</span>
                {showDetectedPaths ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
              </button>
            )}
          </div>

          {showDetectedPaths && activeSystemCount > 0 && (
            <div className="apple-row" style={{ background: 'var(--bg-muted)' }}>
              <div style={{
                width: '100%',
                maxHeight: '140px',
                overflowY: 'auto',
                fontSize: '0.78rem',
                fontFamily: 'monospace',
                color: 'var(--text-muted)',
                display: 'flex',
                flexDirection: 'column',
                gap: '4px'
              }}>
                {status.activeSystemFolders.map((dir) => (
                  <div key={dir} style={{ overflowWrap: 'anywhere', wordBreak: 'break-all' }}>{dir}</div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* 4. Motor de IA Híbrida */}
      <section className="apple-section">
        <div className="apple-section-label">Motor de IA Híbrida</div>
        <div className="apple-group">
          {/* Modelo Local */}
          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon">
                <Cpu size={17} />
              </div>
              <div style={{ minWidth: 0 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span className="apple-row-title">1. Modelo Semántico Local (Prioridad)</span>
                  <span className={`badge ${localSemanticInfo.cachedOnDisk ? '' : 'badge-amber'}`}>
                    {localSemanticInfo.cachedOnDisk
                      ? `Lista (${localSemanticInfo.vectorDocsCount || 0} docs)`
                      : 'Pendiente de activar'}
                  </span>
                </div>
                <div className="apple-row-desc">
                  Modelo <code>{localSemanticInfo.modelId || 'Xenova/multilingual-e5-small'}</code> en tu PC para buscar por significado sin internet.
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              {onPrepareLocalAi && (
                <button
                  type="button"
                  className="btn-primary"
                  style={{ fontSize: '0.82rem', padding: '7px 13px' }}
                  disabled={preparingLocalAi}
                  onClick={async () => {
                    setPreparingLocalAi(true);
                    try {
                      await onPrepareLocalAi();
                    } finally {
                      setPreparingLocalAi(false);
                    }
                  }}
                >
                  <Sparkles size={14} />
                  <span>
                    {preparingLocalAi
                      ? 'Preparando...'
                      : (localSemanticInfo.cachedOnDisk ? 'Actualizar IA Local' : 'Activar IA Local')}
                  </span>
                </button>
              )}

              {onUpdateAiSettings && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={aiStatus.localSemanticEnabled !== false}
                  className={`apple-switch ${aiStatus.localSemanticEnabled !== false ? 'checked' : ''}`}
                  onClick={() => onUpdateAiSettings({ localSemanticEnabled: aiStatus.localSemanticEnabled === false })}
                  title="Priorizar modelo semántico local"
                >
                  <span className="apple-switch-knob" />
                </button>
              )}
            </div>
          </div>

          {/* Respaldo Gemini API */}
          <div className="apple-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <div className="apple-row-left">
                <div className="apple-row-icon soft">
                  <Key size={17} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                    <span className="apple-row-title">2. Respaldo Automático: Gemini API</span>
                    <span className={`badge ${aiStatus.geminiConfigured ? '' : 'badge-gray'}`}>
                      {aiStatus.geminiConfigured ? 'Conectado' : 'Opcional'}
                    </span>
                  </div>
                  <div className="apple-row-desc">
                    Solo se consulta si la búsqueda local no encuentra coincidencias suficientes. Los resúmenes (⋯) siempre son 100% locales sin consumir tokens.
                  </div>
                </div>
              </div>

              {onUpdateAiSettings && (
                <button
                  type="button"
                  role="switch"
                  aria-checked={aiStatus.geminiFallbackEnabled !== false}
                  className={`apple-switch ${aiStatus.geminiFallbackEnabled !== false ? 'checked' : ''}`}
                  onClick={() => onUpdateAiSettings({ geminiFallbackEnabled: aiStatus.geminiFallbackEnabled === false })}
                  title="Escalar a Gemini cuando el motor local no encuentre"
                >
                  <span className="apple-switch-knob" />
                </button>
              )}
            </div>

            {onUpdateAiSettings && (
              <div style={{ paddingLeft: '46px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                  <input
                    type={showGeminiKey ? 'text' : 'password'}
                    className="apple-input"
                    placeholder={aiStatus.geminiConfigured ? `Clave guardada (${aiStatus.geminiKeyMasked}) — ingresa otra para cambiar` : 'Pega tu GEMINI_API_KEY aquí...'}
                    value={geminiKeyInput}
                    onChange={(e) => {
                      setGeminiKeyInput(e.target.value);
                      setGeminiTestResult(null);
                    }}
                    style={{ flex: '1 1 220px' }}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    style={{ padding: '6px 10px' }}
                    onClick={() => setShowGeminiKey((v) => !v)}
                    title={showGeminiKey ? 'Ocultar clave' : 'Mostrar clave'}
                  >
                    {showGeminiKey ? <EyeOff size={15} /> : <Eye size={15} />}
                  </button>
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                  <select
                    value={geminiModelInput}
                    onChange={(e) => setGeminiModelInput(e.target.value)}
                    className="gemini-select"
                    style={{ borderRadius: '10px', padding: '7px 10px' }}
                  >
                    <option value="gemini-4-hydrogen">gemini-4-hydrogen (Recomendado)</option>
                    <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite (Ligero)</option>
                  </select>

                  <button
                    type="button"
                    className="btn-primary"
                    style={{ padding: '7px 14px', fontSize: '0.82rem' }}
                    onClick={async () => {
                      await onUpdateAiSettings({
                        geminiApiKey: geminiKeyInput.trim() || undefined,
                        geminiModel: geminiModelInput
                      });
                      setGeminiKeyInput('');
                    }}
                  >
                    Guardar
                  </button>

                  {onTestGemini && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '7px 12px', fontSize: '0.82rem' }}
                      disabled={testingGemini}
                      onClick={async () => {
                        setTestingGemini(true);
                        try {
                          const res = await onTestGemini(geminiKeyInput.trim());
                          setGeminiTestResult(res);
                        } finally {
                          setTestingGemini(false);
                        }
                      }}
                    >
                      {testingGemini ? 'Probando...' : 'Probar conexión'}
                    </button>
                  )}

                  {aiStatus.geminiConfigured && (
                    <button
                      type="button"
                      className="btn-secondary"
                      style={{ padding: '7px 10px', fontSize: '0.82rem', color: 'var(--danger-text)' }}
                      onClick={() => onUpdateAiSettings({ clearGeminiKey: true })}
                    >
                      Quitar clave
                    </button>
                  )}
                </div>

                {geminiTestResult && (
                  <div style={{
                    fontSize: '0.8rem',
                    padding: '7px 11px',
                    borderRadius: '8px',
                    background: geminiTestResult.ok ? 'var(--success-bg)' : 'var(--danger-bg)',
                    color: geminiTestResult.ok ? 'var(--success-text)' : 'var(--danger-text)',
                    border: `1px solid ${geminiTestResult.ok ? 'var(--success-border)' : 'var(--danger-border)'}`,
                    overflowWrap: 'anywhere',
                    wordBreak: 'break-word'
                  }}>
                    {geminiTestResult.ok
                      ? `Conexión exitosa con Gemini (${geminiTestResult.model}).`
                      : `Error de conexión: ${geminiTestResult.error}`}
                  </div>
                )}

                {(() => {
                  const stats = aiStatus.tokenStats || {};
                  const last = stats.lastRequest;
                  const ctxMax = stats.contextWindowTokens || 1048576;
                  return (
                    <div style={{
                      marginTop: '4px',
                      padding: '12px 14px',
                      borderRadius: '12px',
                      background: 'var(--bg-muted)',
                      border: '1px solid var(--border-light)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '8px',
                      minWidth: 0
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                        <span style={{ fontSize: '0.83rem', fontWeight: '700', color: 'var(--text-main)' }}>
                          Registro de Tokens y Disponibilidad (Gemini)
                        </span>
                        <a
                          href="https://aistudio.google.com/rate-limit"
                          target="_blank"
                          rel="noreferrer"
                          className="btn-soft"
                          style={{ padding: '4px 10px', fontSize: '0.76rem', textDecoration: 'none' }}
                        >
                          Ver cuota disponible en AI Studio
                        </a>
                      </div>

                      <div style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fit, minmax(min(145px, 100%), 1fr))',
                        gap: '8px'
                      }}>
                        <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '8px 10px', minWidth: 0 }}>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-light)' }}>Última búsqueda</div>
                          <div style={{ fontSize: '0.96rem', fontWeight: '700', color: 'var(--accent-text)' }}>
                            {(last?.totalTokens || 0).toLocaleString()} tokens
                          </div>
                          {last && (
                            <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', overflowWrap: 'anywhere' }}>
                              {last.inputTokens.toLocaleString()} ent · {last.outputTokens.toLocaleString()} sal
                            </div>
                          )}
                        </div>

                        <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '8px 10px', minWidth: 0 }}>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-light)' }}>Consumidos hoy</div>
                          <div style={{ fontSize: '0.96rem', fontWeight: '700', color: 'var(--text-main)' }}>
                            {(stats.todayTokens || 0).toLocaleString()} tokens
                          </div>
                          <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                            {stats.todayRequests || 0} consulta(s) hoy
                          </div>
                        </div>

                        <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '8px 10px', minWidth: 0 }}>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-light)' }}>Total acumulado</div>
                          <div style={{ fontSize: '0.96rem', fontWeight: '700', color: 'var(--text-main)' }}>
                            {(stats.allTimeTokens || 0).toLocaleString()} tokens
                          </div>
                          <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                            {stats.allTimeRequests || 0} consulta(s) totales
                          </div>
                        </div>

                        <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-subtle)', borderRadius: '10px', padding: '8px 10px', minWidth: 0 }}>
                          <div style={{ fontSize: '0.72rem', color: 'var(--text-light)' }}>Ventana del modelo</div>
                          <div style={{ fontSize: '0.96rem', fontWeight: '700', color: 'var(--text-main)' }}>
                            {ctxMax.toLocaleString()}
                          </div>
                          <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)' }}>
                            máx. por consulta
                          </div>
                        </div>
                      </div>

                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                        Nota: La API de Gemini devuelve el gasto exacto de cada búsqueda, pero Google no expone el saldo restante de tu cuenta vía API; el disponible depende de tu nivel en Google AI Studio.
                      </div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 5. Historial de Movimientos */}
      <section className="apple-section">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 14px 8px 14px' }}>
          <span className="apple-section-label" style={{ padding: 0 }}>
            Historial de Movimientos
          </span>
          <span className="badge badge-gray">{auditLog.length} registro(s)</span>
        </div>

        <div className="apple-group">
          {auditLog.length === 0 ? (
            <div className="apple-row" style={{ justifyContent: 'center', padding: '26px', color: 'var(--text-light)', fontSize: '0.88rem' }}>
              <History size={16} style={{ marginRight: '6px' }} />
              <span>Todavía no has movido ni reorganizado archivos.</span>
            </div>
          ) : (
            <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.85rem', textAlign: 'left' }}>
                <thead>
                  <tr style={{ background: 'var(--bg-muted)', borderBottom: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}>
                    <th style={{ padding: '11px 16px', fontWeight: '600' }}>Fecha</th>
                    <th style={{ padding: '11px 16px', fontWeight: '600' }}>Documento</th>
                    <th style={{ padding: '11px 16px', fontWeight: '600' }}>Carpeta destino</th>
                    <th style={{ padding: '11px 16px', fontWeight: '600' }}>Estado</th>
                    <th style={{ padding: '11px 16px', fontWeight: '600', textAlign: 'right' }}>Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {auditLog.map((entry) => (
                    <tr key={entry.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                      <td style={{ padding: '11px 16px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                        {new Date(entry.timestamp).toLocaleString()}
                      </td>
                      <td style={{ padding: '11px 16px', fontWeight: '600', color: 'var(--text-main)', overflowWrap: 'anywhere', wordBreak: 'break-word', maxWidth: '280px' }}>
                        {getFileNameFromPath(entry.targetPath || entry.sourcePath)}
                      </td>
                      <td style={{ padding: '11px 16px' }}>
                        <span className="badge">{getFolderNameFromPath(entry.targetPath)}</span>
                      </td>
                      <td style={{ padding: '11px 16px' }}>
                        {entry.undone ? (
                          <span className="badge badge-amber">Deshecho</span>
                        ) : (
                          <span className="badge">Movido</span>
                        )}
                      </td>
                      <td style={{ padding: '11px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                        {!entry.undone && entry.canUndo && (
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '5px 10px', fontSize: '0.79rem', color: 'var(--danger-text)' }}
                            onClick={() => onUndoOperation(entry.id)}
                            title="Devolver este archivo a su ubicación anterior"
                          >
                            <RotateCcw size={13} />
                            <span>Deshacer</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
