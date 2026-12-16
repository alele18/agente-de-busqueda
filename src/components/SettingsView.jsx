import React, { useState, useEffect, useRef } from 'react';
import {
  History,
  RotateCcw,
  Download,
  Upload,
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
  FileSpreadsheet,
  Edit2,
  X,
  Info,
  FolderPlus as FolderCreateIcon
} from 'lucide-react';
import { fileToBase64 } from '../utils/fileUpload';

function InfoHint({ text }) {
  const [pinned, setPinned] = useState(false);
  return (
    <button
      type="button"
      className={`info-hint ${pinned ? 'open' : ''}`}
      onClick={(e) => {
        e.stopPropagation();
        setPinned((v) => !v);
      }}
      onBlur={() => setPinned(false)}
      aria-label={text}
    >
      <Info size={14} />
      <span className="info-hint-bubble" role="tooltip">
        {text}
      </span>
    </button>
  );
}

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
  folders = [],
  theme = 'light',
  onChangeTheme,
  auditLog = [],
  onUndoOperation,
  onExportBackup,
  onDownloadBackup,
  onRestoreBackup,
  onRevealFolder,
  onExportCsv,
  onReindex,
  onUpdateSystemFolders,
  onUpdateAiSettings,
  onPrepareLocalAi,
  onTestGemini,
  onUploadFolder,
  onUploadFiles,
  onCreateFolder,
  onRenameFolder,
  onDeleteFolder,
  onGoToExplorer,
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
  const [restoringBackup, setRestoringBackup] = useState(false);
  const [restoreReport, setRestoreReport] = useState(null);
  const restoreInputRef = useRef(null);

  // Selector directo de carpeta / archivos del PC para crear o agregar a carpeta existente
  const pcFolderInputRef = useRef(null);
  const pcFilesInputRef = useRef(null);
  const [pendingImport, setPendingImport] = useState(null); // { kind: 'folder' | 'files', files: File[], sourceFolderName: string }
  const [importTargetMode, setImportTargetMode] = useState('new'); // 'new' | 'existing'
  const [importNewFolderName, setImportNewFolderName] = useState('');
  const [importExistingFolder, setImportExistingFolder] = useState('');
  const [showImportFileList, setShowImportFileList] = useState(false);
  const [importingToAgent, setImportingToAgent] = useState(false);

  // Gestión / edición directa de carpetas ya agregadas al agente
  const [editingFolderName, setEditingFolderName] = useState(null);
  const [editingFolderValue, setEditingFolderValue] = useState('');
  const [confirmDeleteFolder, setConfirmDeleteFolder] = useState(null);
  const [quickNewFolderName, setQuickNewFolderName] = useState('');
  const [savingFolderAction, setSavingFolderAction] = useState(false);

  // Paneles desplegables bajo demanda para mantener Configuración limpia y organizada
  const [showAgentFoldersPanel, setShowAgentFoldersPanel] = useState(false);
  const [showStoragePaths, setShowStoragePaths] = useState(false);
  const [showGeminiDetails, setShowGeminiDetails] = useState(false);
  const [showGeminiTokens, setShowGeminiTokens] = useState(false);
  const [showAuditHistory, setShowAuditHistory] = useState(false);

  const aiStatus = status?.aiStatus || {};
  const localSemanticInfo = aiStatus.localSemantic || {};
  const lastBackup = status?.lastBackup || null;

  useEffect(() => {
    if (aiStatus.geminiModel) {
      setGeminiModelInput(aiStatus.geminiModel);
    }
  }, [aiStatus.geminiModel]);

  const handleRestoreFileSelected = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !onRestoreBackup || restoringBackup) return;
    setRestoringBackup(true);
    setRestoreReport(null);
    try {
      const res = await onRestoreBackup(file);
      if (res?.success) {
        setRestoreReport(res);
      }
    } finally {
      setRestoringBackup(false);
    }
  };

  const handlePickPcFolder = (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) return;
    const firstRel = picked[0]?.webkitRelativePath || '';
    const detectedName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Carpeta_Importada';
    const matchingExisting = folders.find((f) => f.name.toLowerCase() === detectedName.toLowerCase());

    setPendingImport({ kind: 'folder', files: picked, sourceFolderName: detectedName });
    setImportNewFolderName(detectedName);
    setImportExistingFolder(matchingExisting ? matchingExisting.name : (folders[0]?.name || ''));
    setImportTargetMode(matchingExisting ? 'existing' : 'new');
    setShowImportFileList(false);
  };

  const handlePickPcFiles = (e) => {
    const picked = Array.from(e.target.files || []);
    e.target.value = '';
    if (picked.length === 0) return;
    setPendingImport({ kind: 'files', files: picked, sourceFolderName: '' });
    setImportNewFolderName('');
    setImportExistingFolder(folders[0]?.name || '');
    setImportTargetMode(folders.length > 0 ? 'existing' : 'new');
    setShowImportFileList(false);
  };

  const removePendingImportFile = (idxToRemove) => {
    setPendingImport((prev) => {
      if (!prev) return null;
      const next = prev.files.filter((_, i) => i !== idxToRemove);
      return next.length > 0 ? { ...prev, files: next } : null;
    });
  };

  const handleConfirmImportToAgent = async (e) => {
    e.preventDefault();
    if (!pendingImport || pendingImport.files.length === 0 || importingToAgent) return;

    const targetFolder = importTargetMode === 'existing'
      ? importExistingFolder
      : importNewFolderName.trim();
    if (!targetFolder) return;

    setImportingToAgent(true);
    try {
      const payloadFiles = await Promise.all(
        pendingImport.files.map(async (f) => ({
          name: f.name,
          fileName: f.name,
          relativePath: f.webkitRelativePath || f.name,
          base64: await fileToBase64(f)
        }))
      );

      if (pendingImport.kind === 'folder' && onUploadFolder) {
        await onUploadFolder(targetFolder, payloadFiles);
      } else if (onUploadFiles) {
        await onUploadFiles(payloadFiles, targetFolder);
      }

      setPendingImport(null);
      setImportNewFolderName('');
      setShowImportFileList(false);
      setShowAgentFoldersPanel(true);
    } finally {
      setImportingToAgent(false);
    }
  };

  const handleSaveRenameAgentFolder = async (oldName) => {
    const trimmed = editingFolderValue.trim();
    if (!trimmed || !onRenameFolder) return;
    if (trimmed === oldName) {
      setEditingFolderName(null);
      return;
    }
    setSavingFolderAction(true);
    try {
      const ok = await onRenameFolder(oldName, trimmed);
      if (ok) {
        setEditingFolderName(null);
        setEditingFolderValue('');
      }
    } finally {
      setSavingFolderAction(false);
    }
  };

  const handleConfirmDeleteAgentFolder = async (folderName) => {
    if (!onDeleteFolder) return;
    setSavingFolderAction(true);
    try {
      const res = await onDeleteFolder(folderName, true);
      if (res?.success) {
        setConfirmDeleteFolder(null);
      }
    } finally {
      setSavingFolderAction(false);
    }
  };

  const handleQuickCreateAgentFolder = async (e) => {
    e.preventDefault();
    const trimmed = quickNewFolderName.trim();
    if (!trimmed || !onCreateFolder) return;
    setSavingFolderAction(true);
    try {
      const res = await onCreateFolder(trimmed);
      if (res?.success) {
        setQuickNewFolderName('');
      }
    } finally {
      setSavingFolderAction(false);
    }
  };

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

      {/* 1. Carpetas del Agente (Selección directa desde tu PC + Gestión) */}
      <section className="apple-section">
        <div className="apple-section-label">Carpetas del Agente</div>

        <div className="apple-group">
          {/* Seleccionar carpeta o archivos del PC */}
          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon">
                <FolderPlus size={17} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                <span className="apple-row-title">Seleccionar carpeta o archivos del PC</span>
                <InfoHint text="Elige cualquier carpeta o archivo de tu equipo para crear una carpeta nueva en el agente o agregarlos a una carpeta que ya exista." />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flexShrink: 0 }}>
              <input
                ref={pcFolderInputRef}
                type="file"
                webkitdirectory=""
                directory=""
                multiple
                style={{ display: 'none' }}
                onChange={handlePickPcFolder}
              />
              <input
                ref={pcFilesInputRef}
                type="file"
                multiple
                style={{ display: 'none' }}
                onChange={handlePickPcFiles}
              />

              <button
                type="button"
                className="btn-primary"
                disabled={importingToAgent}
                onClick={() => pcFolderInputRef.current?.click()}
              >
                <FolderOpen size={15} />
                <span>Seleccionar carpeta</span>
              </button>

              <button
                type="button"
                className="btn-secondary"
                disabled={importingToAgent}
                onClick={() => pcFilesInputRef.current?.click()}
              >
                <Upload size={15} />
                <span>Seleccionar archivos</span>
              </button>
            </div>
          </div>

          {/* Panel destino al seleccionar carpeta o archivos */}
          {pendingImport && (
            <form
              onSubmit={handleConfirmImportToAgent}
              className="apple-row"
              style={{ flexDirection: 'column', alignItems: 'stretch', gap: '12px', background: 'var(--bg-muted)' }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                  <span className="badge">
                    {pendingImport.kind === 'folder'
                      ? `Carpeta: ${pendingImport.sourceFolderName}`
                      : 'Archivos seleccionados'}
                  </span>
                  <span className="badge badge-gray">
                    {pendingImport.files.length} archivo(s)
                  </span>
                </div>

                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '4px 10px', fontSize: '0.77rem' }}
                  onClick={() => setShowImportFileList((v) => !v)}
                >
                  <span>{showImportFileList ? 'Ocultar lista' : 'Ver archivos'}</span>
                  {showImportFileList ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </div>

              {showImportFileList && (
                <div style={{
                  maxHeight: '160px',
                  overflowY: 'auto',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '5px',
                  padding: '8px',
                  borderRadius: '10px',
                  background: 'var(--bg-surface)',
                  border: '1px solid var(--border-subtle)'
                }}>
                  {pendingImport.files.map((f, idx) => (
                    <div
                      key={`${f.name}-${idx}`}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '0.79rem' }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: 'var(--text-main)' }}>
                        {f.webkitRelativePath || f.name}
                      </span>
                      <button
                        type="button"
                        onClick={() => removePendingImportFile(idx)}
                        style={{ color: 'var(--danger-text)', display: 'inline-flex', flexShrink: 0 }}
                        title="Quitar archivo"
                      >
                        <X size={13} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                <div className="apple-segmented" role="group" aria-label="Destino de importación">
                  <button
                    type="button"
                    className={`apple-segmented-btn ${importTargetMode === 'new' ? 'active' : ''}`}
                    onClick={() => setImportTargetMode('new')}
                  >
                    <span>Crear carpeta nueva</span>
                  </button>
                  <button
                    type="button"
                    className={`apple-segmented-btn ${importTargetMode === 'existing' ? 'active' : ''}`}
                    disabled={folders.length === 0}
                    onClick={() => {
                      setImportTargetMode('existing');
                      if (!importExistingFolder && folders[0]) {
                        setImportExistingFolder(folders[0].name);
                      }
                    }}
                    title={folders.length === 0 ? 'Aún no tienes carpetas creadas en el agente' : 'Agregar a una carpeta ya existente'}
                  >
                    <span>Agregar a existente</span>
                  </button>
                </div>

                {importTargetMode === 'new' ? (
                  <input
                    type="text"
                    className="apple-input"
                    placeholder="Nombre de la nueva carpeta..."
                    value={importNewFolderName}
                    onChange={(e) => setImportNewFolderName(e.target.value)}
                    style={{ flex: '1 1 200px', background: 'var(--bg-surface)', height: '38px' }}
                    required
                  />
                ) : (
                  <select
                    className="gemini-select"
                    value={importExistingFolder}
                    onChange={(e) => setImportExistingFolder(e.target.value)}
                    style={{ flex: '1 1 200px', borderRadius: '10px', height: '38px', padding: '0 12px' }}
                  >
                    {folders.map((f) => (
                      <option key={f.name} value={f.name}>
                        {f.name} ({f.count || 0} archivo(s))
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={importingToAgent}
                  onClick={() => setPendingImport(null)}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={
                    importingToAgent ||
                    (importTargetMode === 'new' ? !importNewFolderName.trim() : !importExistingFolder)
                  }
                >
                  <Check size={15} />
                  <span>
                    {importingToAgent
                      ? 'Guardando...'
                      : (importTargetMode === 'new'
                        ? `Crear "${importNewFolderName.trim() || 'carpeta'}" y agregar (${pendingImport.files.length})`
                        : `Agregar ${pendingImport.files.length} archivo(s) a "${importExistingFolder}"`)}
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* Gestión directa de carpetas ya agregadas al agente (desplegable bajo demanda) */}
          <div className="apple-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '10px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '8px' }}>
              <div className="apple-row-left">
                <div className="apple-row-icon soft">
                  <Folder size={17} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                    <span className="apple-row-title" style={{ fontSize: '0.92rem' }}>
                      Tus carpetas en el agente
                    </span>
                    <span className="badge badge-gray" style={{ fontSize: '0.73rem' }}>
                      {folders.length}
                    </span>
                    <InfoHint text="Renombra, elimina (resguardando archivos en Inbox) o crea nuevas carpetas del agente." />
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                {onGoToExplorer && folders.length > 0 && (
                  <button
                    type="button"
                    className="btn-soft"
                    style={{ padding: '6px 11px', fontSize: '0.79rem' }}
                    onClick={onGoToExplorer}
                  >
                    <FolderOpen size={13} />
                    <span>Explorador</span>
                  </button>
                )}
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '6px 12px', fontSize: '0.8rem' }}
                  onClick={() => setShowAgentFoldersPanel((v) => !v)}
                >
                  <span>{showAgentFoldersPanel ? 'Ocultar' : 'Gestionar'}</span>
                  {showAgentFoldersPanel ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
              </div>
            </div>

            {showAgentFoldersPanel && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' }}>
            {folders.length === 0 ? (
              <div style={{ fontSize: '0.82rem', color: 'var(--text-light)', padding: '8px 2px' }}>
                Todavía no tienes carpetas creadas en el agente. Usa <strong>Analizar carpetas del PC</strong> arriba o crea una manualmente aquí:
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                {folders.map((folder) => {
                  const isEditing = editingFolderName === folder.name;
                  const isDeleting = confirmDeleteFolder === folder.name;
                  return (
                    <div
                      key={folder.name}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '10px',
                        padding: '9px 12px',
                        borderRadius: '11px',
                        background: 'var(--bg-muted)',
                        border: '1px solid var(--border-subtle)',
                        flexWrap: 'wrap'
                      }}
                    >
                      {isEditing ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flex: '1 1 240px', flexWrap: 'wrap' }}>
                          <Folder size={16} color="var(--accent-text)" style={{ flexShrink: 0 }} />
                          <input
                            type="text"
                            className="apple-input"
                            value={editingFolderValue}
                            onChange={(e) => setEditingFolderValue(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') handleSaveRenameAgentFolder(folder.name);
                              if (e.key === 'Escape') setEditingFolderName(null);
                            }}
                            autoFocus
                            style={{ flex: '1 1 160px', maxWidth: '280px', padding: '5px 10px', background: 'var(--bg-surface)' }}
                          />
                          <button
                            type="button"
                            className="btn-primary"
                            style={{ padding: '5px 11px', fontSize: '0.78rem' }}
                            disabled={savingFolderAction || !editingFolderValue.trim()}
                            onClick={() => handleSaveRenameAgentFolder(folder.name)}
                          >
                            Guardar
                          </button>
                          <button
                            type="button"
                            className="btn-secondary"
                            style={{ padding: '5px 10px', fontSize: '0.78rem' }}
                            onClick={() => setEditingFolderName(null)}
                          >
                            Cancelar
                          </button>
                        </div>
                      ) : (
                        <>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '9px', minWidth: 0, flex: '1 1 180px' }}>
                            <Folder size={16} color="var(--accent-text)" style={{ flexShrink: 0 }} />
                            <span style={{ fontWeight: '600', fontSize: '0.88rem', color: 'var(--text-main)', overflowWrap: 'anywhere' }}>
                              {folder.name}
                            </span>
                            <span className="badge badge-gray" style={{ fontSize: '0.72rem', flexShrink: 0 }}>
                              {folder.count || 0} archivo(s)
                            </span>
                          </div>

                          {isDeleting ? (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                              <span style={{ fontSize: '0.77rem', color: 'var(--danger-text)' }}>
                                {folder.count > 0
                                  ? `Sus ${folder.count} archivo(s) pasarán al Inbox. ¿Eliminar?`
                                  : '¿Eliminar carpeta vacía?'}
                              </span>
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: '4px 10px', fontSize: '0.76rem', color: 'var(--danger-text)', borderColor: 'var(--danger-border)' }}
                                disabled={savingFolderAction}
                                onClick={() => handleConfirmDeleteAgentFolder(folder.name)}
                              >
                                Confirmar
                              </button>
                              <button
                                type="button"
                                className="btn-secondary"
                                style={{ padding: '4px 9px', fontSize: '0.76rem' }}
                                onClick={() => setConfirmDeleteFolder(null)}
                              >
                                Cancelar
                              </button>
                            </div>
                          ) : (
                            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
                              {onRenameFolder && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '5px 9px', fontSize: '0.77rem' }}
                                  onClick={() => {
                                    setConfirmDeleteFolder(null);
                                    setEditingFolderName(folder.name);
                                    setEditingFolderValue(folder.name);
                                  }}
                                  title="Renombrar carpeta"
                                >
                                  <Edit2 size={13} />
                                  <span>Editar</span>
                                </button>
                              )}
                              {onDeleteFolder && (
                                <button
                                  type="button"
                                  className="btn-secondary"
                                  style={{ padding: '5px 8px', color: 'var(--danger-text)' }}
                                  onClick={() => {
                                    setEditingFolderName(null);
                                    setConfirmDeleteFolder(folder.name);
                                  }}
                                  title="Eliminar carpeta del agente"
                                >
                                  <Trash2 size={13} />
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {onCreateFolder && (
              <form onSubmit={handleQuickCreateAgentFolder} style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center', marginTop: '2px' }}>
                <input
                  type="text"
                  className="apple-input"
                  placeholder="Crear carpeta nueva directamente en el agente..."
                  value={quickNewFolderName}
                  onChange={(e) => setQuickNewFolderName(e.target.value)}
                  style={{ flex: '1 1 220px', height: '36px' }}
                />
                <button
                  type="submit"
                  className="btn-secondary"
                  disabled={!quickNewFolderName.trim() || savingFolderAction}
                  style={{ height: '36px', padding: '0 13px', fontSize: '0.82rem' }}
                >
                  <FolderCreateIcon size={14} />
                  <span>Crear carpeta</span>
                </button>
              </form>
            )}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* 2. Apariencia */}
      <section className="apple-section">
        <div className="apple-section-label">Apariencia</div>
        <div className="apple-group">
          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon">
                {theme === 'dark' ? <Moon size={17} /> : <Sun size={17} />}
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                <span className="apple-row-title">Aspecto de la aplicación</span>
                <InfoHint text="Alterna entre Modo Claro y Modo Oscuro neutro (tonos gris carbón estilo Gemini / Antigravity)." />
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

      {/* 3. Respaldo Completo y Migración */}
      <section className="apple-section">
        <div className="apple-section-label">Respaldo Completo y Migración</div>
        <div className="apple-group">
          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon">
                <Archive size={17} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                <span className="apple-row-title">Copia fiel del sistema (.zip)</span>
                <InfoHint text="Empaqueta TODAS tus carpetas (incl. vacías y subcarpetas), archivos, Inbox, configuración, historial, resúmenes y vectores con verificación SHA-256. Compatible con Windows y WinRAR para migrar a otra laptop." />
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', flexShrink: 0 }}>
              <button
                type="button"
                className="btn-primary"
                onClick={handleRunBackup}
                disabled={creatingBackup}
              >
                <Archive size={15} />
                <span>{creatingBackup ? 'Comprimiendo...' : 'Crear respaldo (.zip)'}</span>
              </button>

              {onRestoreBackup && (
                <>
                  <input
                    ref={restoreInputRef}
                    type="file"
                    accept=".zip,application/zip"
                    style={{ display: 'none' }}
                    onChange={handleRestoreFileSelected}
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={restoringBackup}
                    onClick={() => restoreInputRef.current?.click()}
                    title="Importar un respaldo completo .zip para migrar todos los datos a este equipo"
                  >
                    <Upload size={15} />
                    <span>{restoringBackup ? 'Restaurando...' : 'Restaurar (.zip)'}</span>
                  </button>
                </>
              )}
            </div>
          </div>

          {restoreReport && (
            <div className="apple-row" style={{ background: 'var(--success-bg)', color: 'var(--success-text)', fontSize: '0.83rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span>
                  Migración completada: <strong>{restoreReport.restoredFilesCount} archivo(s)</strong>, <strong>{restoreReport.restoredFoldersCount} carpeta(s)</strong> y {restoreReport.restoredStateFiles?.length || 0} archivo(s) de estado restaurados ({restoreReport.verifiedChecksumsCount || 0} SHA-256 verificados).
                </span>
              </div>
              <button
                type="button"
                className="btn-secondary"
                style={{ padding: '4px 8px', fontSize: '0.75rem' }}
                onClick={() => setRestoreReport(null)}
              >
                <X size={13} />
              </button>
            </div>
          )}

          {lastBackup && (
            <div className="apple-row" style={{ background: 'var(--bg-muted)' }}>
              <div className="apple-row-left">
                <div className="apple-row-icon soft">
                  <CheckCircle2 size={17} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div className="apple-row-title" style={{ fontSize: '0.88rem' }}>
                    {lastBackup.fileName}
                  </div>
                  <div className="apple-row-desc">
                    {lastBackup.date ? new Date(lastBackup.date).toLocaleString() : 'Reciente'}
                    {lastBackup.foldersCount !== undefined ? ` · ${lastBackup.foldersCount} carpeta(s)` : ''}
                    {lastBackup.archivedFilesCount !== undefined ? ` · ${lastBackup.archivedFilesCount} archivo(s)` : ''}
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
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                <span className="apple-row-title">Listado en Excel (.csv)</span>
                <InfoHint text="Exporta una hoja de cálculo con rutas, carpetas, formatos, tamaños y hashes SHA-256 de tus documentos." />
              </div>
            </div>

            <button type="button" className="btn-secondary" onClick={onExportCsv} style={{ flexShrink: 0 }}>
              <Download size={15} />
              <span>Descargar CSV</span>
            </button>
          </div>

          {(status?.dataDir || status?.workspaceDir) && (
            <div className="apple-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '8px', padding: '11px 18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' }}>
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  Ubicación de carpetas y respaldos en el PC
                </span>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ padding: '5px 10px', fontSize: '0.77rem' }}
                  onClick={() => setShowStoragePaths((v) => !v)}
                >
                  <span>{showStoragePaths ? 'Ocultar rutas' : 'Ver rutas'}</span>
                  {showStoragePaths ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                </button>
              </div>

              {showStoragePaths && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', paddingTop: '6px', borderTop: '1px solid var(--border-subtle)' }}>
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
                <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                  <span className="apple-row-title">Buscar automáticamente en todo mi PC</span>
                  <InfoHint text="Indexa Escritorio, Documentos, Descargas y discos locales de forma automática y en segundo plano, sin necesidad de actualizar manualmente." />
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexShrink: 0 }}>
                {activeSystemCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowDetectedPaths((prev) => !prev)}
                    style={{ fontSize: '0.8rem', color: 'var(--text-muted)', display: 'inline-flex', alignItems: 'center', gap: '4px' }}
                  >
                    <span>{activeSystemCount} ubicación(es)</span>
                    {showDetectedPaths ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                )}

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

      {/* 4. Motor de IA Híbrida (desplegable limpio bajo demanda) */}
      <section className="apple-section">
        <div className="apple-section-label">Motor de IA Híbrida</div>
        <div className="apple-group">
          {/* Modelo Local (siempre activo, sin botón para desactivar) */}
          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon">
                <Cpu size={17} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                <span className="apple-row-title">1. IA Local (Motor Offline)</span>
                <span
                  className="badge"
                  style={{
                    background: 'var(--success-bg)',
                    color: 'var(--success-text)',
                    borderColor: 'var(--success-border)'
                  }}
                >
                  {localSemanticInfo.cachedOnDisk
                    ? `Siempre activa (${localSemanticInfo.vectorDocsCount || 0} docs)`
                    : 'Siempre activa'}
                </span>
                <InfoHint
                  text={
                    localSemanticInfo.cachedOnDisk
                      ? `Motor offline activo de forma permanente (BM25 + ${localSemanticInfo.modelId || 'Xenova/multilingual-e5-small'}, 0 tokens). Se sincroniza automáticamente en segundo plano.`
                      : `Motor offline activo de forma permanente (0 tokens). Si deseas añadir búsqueda semántica profunda sin internet, pulsa Descargar modelo una sola vez (~129 MB).`
                  }
                />
              </div>
            </div>

            {onPrepareLocalAi && !localSemanticInfo.cachedOnDisk && (
              <button
                type="button"
                className="btn-primary"
                style={{ fontSize: '0.8rem', padding: '6px 12px', flexShrink: 0 }}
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
                <span>{preparingLocalAi ? 'Descargando...' : 'Descargar modelo'}</span>
              </button>
            )}
          </div>

          {/* Respaldo Gemini API */}
          <div className="apple-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: '12px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' }}>
              <div className="apple-row-left">
                <div className="apple-row-icon soft">
                  <Key size={17} />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap' }}>
                    <span className="apple-row-title">2. Gemini API</span>
                    <span className={`badge ${aiStatus.geminiConfigured ? '' : 'badge-gray'}`}>
                      {aiStatus.geminiConfigured ? 'Conectado' : 'Opcional'}
                    </span>
                    <InfoHint text="Respaldo automático si la búsqueda local no encuentra coincidencias suficientes (se indica con un punto morado). Los resúmenes (⋯) siempre son 100% locales." />
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                <button
                  type="button"
                  className="btn-secondary"
                  style={{ fontSize: '0.8rem', padding: '6px 12px' }}
                  onClick={() => setShowGeminiDetails((v) => !v)}
                >
                  <span>{showGeminiDetails ? 'Ocultar' : 'Configurar'}</span>
                  {showGeminiDetails ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>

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
            </div>

            {showGeminiDetails && onUpdateAiSettings && (
              <div style={{ paddingTop: '10px', borderTop: '1px solid var(--border-subtle)', display: 'flex', flexDirection: 'column', gap: '10px' }}>
                <div className="apple-row-desc" style={{ marginTop: 0 }}>
                  Solo se consulta si la búsqueda local no encuentra coincidencias suficientes. Los resúmenes (⋯) siempre son 100% locales sin consumir tokens.
                </div>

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

                  <button
                    type="button"
                    className="btn-soft"
                    style={{ padding: '7px 11px', fontSize: '0.79rem', marginLeft: 'auto' }}
                    onClick={() => setShowGeminiTokens((v) => !v)}
                  >
                    <span>{showGeminiTokens ? 'Ocultar tokens' : 'Ver tokens'}</span>
                    {showGeminiTokens ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                  </button>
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

                {showGeminiTokens && (() => {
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

      {/* 5. Historial de Movimientos (desplegable bajo demanda) */}
      <section className="apple-section">
        <div className="apple-section-label">Historial de Movimientos</div>
        <div className="apple-group">
          <div className="apple-row">
            <div className="apple-row-left">
              <div className="apple-row-icon soft">
                <History size={17} />
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '7px', flexWrap: 'wrap', minWidth: 0 }}>
                <span className="apple-row-title">Registro de movimientos y reversión</span>
                <span className="badge badge-gray">{auditLog.length} registro(s)</span>
                <InfoHint text="Consulta el historial completo de archivos movidos u organizados y revierte cambios con Deshacer." />
              </div>
            </div>

            <button
              type="button"
              className="btn-secondary"
              style={{ padding: '6px 12px', fontSize: '0.8rem', flexShrink: 0 }}
              onClick={() => setShowAuditHistory((v) => !v)}
            >
              <span>{showAuditHistory ? 'Ocultar' : 'Ver historial'}</span>
              {showAuditHistory ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
            </button>
          </div>

          {showAuditHistory && (
            auditLog.length === 0 ? (
              <div className="apple-row" style={{ justifyContent: 'center', padding: '22px', color: 'var(--text-light)', fontSize: '0.86rem' }}>
                <History size={15} style={{ marginRight: '6px' }} />
                <span>Todavía no has movido ni reorganizado archivos.</span>
              </div>
            ) : (
              <div style={{ overflowX: 'auto', maxWidth: '100%', borderTop: '1px solid var(--border-subtle)' }}>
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
            )
          )}
        </div>
      </section>
    </div>
  );
}
