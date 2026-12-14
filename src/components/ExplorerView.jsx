import React, { useState, useRef, useEffect } from 'react';
import {
  Folder,
  FolderPlus,
  FileText,
  Plus,
  ExternalLink,
  FolderOpen,
  Upload,
  X,
  Edit2,
  ArrowRightLeft,
  Search,
  CheckCircle2,
  Copy,
  Check,
  HardDrive
} from 'lucide-react';
import { fileToBase64, getFormatLabel } from '../utils/fileUpload';

export default function ExplorerView({
  documents,
  inboxItems = [],
  systemDocuments = [],
  systemDocumentsTotal = 0,
  folders,
  onCreateFolder,
  onRenameFolder,
  onUploadFolder,
  onUploadFiles,
  onMoveDocument,
  onMoveDocumentsBatch,
  onCentralizedSearch,
  onOpenFile,
  onRevealFolder,
  feedbackMsg
}) {
  const [selectedFolder, setSelectedFolder] = useState('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [searchAllFolders, setSearchAllFolders] = useState(true);
  const [centralSearchResults, setCentralSearchResults] = useState(null);
  const [searching, setSearching] = useState(false);
  const [copiedPath, setCopiedPath] = useState(null);

  const handleCopyPath = async (filePath) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(filePath);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = filePath;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedPath(filePath);
      setTimeout(() => setCopiedPath((prev) => (prev === filePath ? null : prev)), 2000);
    } catch {
      // Ignorar si el navegador bloquea el portapapeles
    }
  };

  // Modal: Crear carpeta
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [creatingFolderLoading, setCreatingFolderLoading] = useState(false);
  const [createFolderError, setCreateFolderError] = useState('');

  // Modal: Seleccionar archivos para agregar a carpeta (prioridad dentro de la app + opción cargar desde el sistema)
  const [addFilesTargetFolder, setAddFilesTargetFolder] = useState(null);
  const [addFilesJustCreated, setAddFilesJustCreated] = useState(false);
  const [addFilesTab, setAddFilesTab] = useState('app'); // 'app' | 'pc'
  const [addFilesScope, setAddFilesScope] = useState('all'); // 'all' | 'inbox' | 'folders' | 'system'
  const [addFilesPcList, setAddFilesPcList] = useState([]);
  const [addFilesSelectedDocs, setAddFilesSelectedDocs] = useState([]);
  const [addFilesExistingFilter, setAddFilesExistingFilter] = useState('');
  const [addFilesSearchResults, setAddFilesSearchResults] = useState(null);
  const [addFilesSearching, setAddFilesSearching] = useState(false);
  const [addFilesSubmitting, setAddFilesSubmitting] = useState(false);
  const [addFilesDragging, setAddFilesDragging] = useState(false);

  // Modal: Renombrar carpeta
  const [renamingFolder, setRenamingFolder] = useState(null);
  const [renameFolderInput, setRenameFolderInput] = useState('');

  // Modal: Subir archivos (cualquier formato) con carpeta asignada por el usuario
  const [uploadModalOpen, setUploadModalOpen] = useState(false);
  const [pendingUploadFiles, setPendingUploadFiles] = useState([]);
  const [uploadTargetMode, setUploadTargetMode] = useState('existing'); // 'existing' | 'new' | 'inbox'
  const [uploadExistingFolder, setUploadExistingFolder] = useState('');
  const [uploadNewFolderName, setUploadNewFolderName] = useState('');
  const [isDragging, setIsDragging] = useState(false);

  // Modal: Subir carpeta completa con nombre editable por el usuario
  const [folderUploadDraft, setFolderUploadDraft] = useState(null);
  const [folderUploadCustomName, setFolderUploadCustomName] = useState('');

  // Modal: Mover documento a otra carpeta
  const [movingDoc, setMovingDoc] = useState(null);
  const [moveTargetMode, setMoveTargetMode] = useState('existing');
  const [moveExistingFolder, setMoveExistingFolder] = useState('');
  const [moveNewFolderName, setMoveNewFolderName] = useState('');

  const folderInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const addFilesInputRef = useRef(null);

  // Búsqueda centralizada conectada al motor híbrido del servidor
  useEffect(() => {
    const q = searchTerm.trim();
    if (!q) {
      setCentralSearchResults(null);
      return;
    }

    let cancelled = false;
    setSearching(true);

    const timer = setTimeout(async () => {
      try {
        const scopeFolder = searchAllFolders ? 'all' : selectedFolder;
        const res = await onCentralizedSearch(q, scopeFolder, true);
        if (!cancelled) {
          setCentralSearchResults(res.results || []);
        }
      } catch {
        if (!cancelled) setCentralSearchResults([]);
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [searchTerm, searchAllFolders, selectedFolder, documents]);

  const openAddFilesModal = (folderName, justCreated = false) => {
    setAddFilesTargetFolder(folderName);
    setAddFilesJustCreated(justCreated);
    setAddFilesTab('app');
    setAddFilesScope('all');
    setAddFilesPcList([]);
    setAddFilesSelectedDocs([]);
    setAddFilesExistingFilter('');
    setAddFilesSearchResults(null);
    setAddFilesSearching(false);
    setAddFilesDragging(false);
  };

  const closeAddFilesModal = () => {
    if (addFilesSubmitting) return;
    setAddFilesTargetFolder(null);
    setAddFilesJustCreated(false);
    setAddFilesPcList([]);
    setAddFilesSelectedDocs([]);
    setAddFilesExistingFilter('');
    setAddFilesSearchResults(null);
    setAddFilesSearching(false);
    setAddFilesDragging(false);
  };

  useEffect(() => {
    if (!addFilesTargetFolder) return;
    const q = addFilesExistingFilter.trim();
    if (!q || !onCentralizedSearch) {
      setAddFilesSearchResults(null);
      setAddFilesSearching(false);
      return;
    }

    let cancelled = false;
    setAddFilesSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await onCentralizedSearch(q, 'all', true);
        if (!cancelled) {
          setAddFilesSearchResults((res?.results || []).map(r => r.document).filter(Boolean));
        }
      } catch {
        if (!cancelled) setAddFilesSearchResults([]);
      } finally {
        if (!cancelled) setAddFilesSearching(false);
      }
    }, 200);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [addFilesExistingFilter, addFilesTargetFolder]);

  const appendPcFilesToAddModal = (fileList) => {
    const incoming = Array.from(fileList || []);
    if (incoming.length === 0) return;
    setAddFilesPcList((prev) => {
      const seen = new Set(prev.map(f => `${f.name}_${f.size}_${f.lastModified}`));
      const next = [...prev];
      for (const file of incoming) {
        const key = `${file.name}_${file.size}_${file.lastModified}`;
        if (!seen.has(key)) {
          seen.add(key);
          next.push(file);
        }
      }
      return next;
    });
  };

  const handleAddFilesPcInputChange = (e) => {
    appendPcFilesToAddModal(e.target.files);
    e.target.value = '';
  };

  const handleRemovePcFileFromAddModal = (idxToRemove) => {
    setAddFilesPcList((prev) => prev.filter((_, idx) => idx !== idxToRemove));
  };

  const toggleExistingFileSelection = (docItem) => {
    setAddFilesSelectedDocs((prev) => {
      const exists = prev.some(item => item.path === docItem.path);
      return exists ? prev.filter(item => item.path !== docItem.path) : [...prev, docItem];
    });
  };

  const normalizeCandidate = (doc, sourceType) => {
    if (sourceType === 'inbox' || doc.inInbox) {
      return {
        ...doc,
        _sourceType: 'inbox',
        _sourceLabel: 'Bandeja de Entrada'
      };
    }
    if (sourceType === 'system' || doc.isSystem) {
      return {
        ...doc,
        _sourceType: 'system',
        _sourceLabel: `PC: ${doc.folder || 'Sistema'}`
      };
    }
    return {
      ...doc,
      _sourceType: 'folders',
      _sourceLabel: `Carpeta: ${doc.folder}`
    };
  };

  const buildLocalAppCandidates = () => {
    const map = new Map();
    const pushItem = (doc, type) => {
      if (!doc?.path) return;
      if (!doc.inInbox && !doc.isSystem && doc.folder === addFilesTargetFolder) return;
      if (!map.has(doc.path)) {
        map.set(doc.path, normalizeCandidate(doc, type));
      }
    };
    inboxItems.forEach(item => pushItem(item, 'inbox'));
    documents.forEach(doc => pushItem(doc, 'folders'));
    systemDocuments.forEach(doc => pushItem(doc, 'system'));
    return Array.from(map.values());
  };

  const localAppCandidates = buildLocalAppCandidates();
  const inboxCandidatesCount = localAppCandidates.filter(c => c._sourceType === 'inbox').length;
  const folderCandidatesCount = localAppCandidates.filter(c => c._sourceType === 'folders').length;
  const systemCandidatesCount = localAppCandidates.filter(c => c._sourceType === 'system').length;

  const baseAppCandidates = (() => {
    const q = addFilesExistingFilter.trim().toLowerCase();
    if (!q) return localAppCandidates;

    const merged = new Map();
    for (const item of localAppCandidates) {
      const matchesLocal =
        (item.originalName || '').toLowerCase().includes(q) ||
        (item._sourceLabel || '').toLowerCase().includes(q) ||
        (item.path || '').toLowerCase().includes(q);
      if (matchesLocal) {
        merged.set(item.path, item);
      }
    }
    if (Array.isArray(addFilesSearchResults)) {
      for (const doc of addFilesSearchResults) {
        if (!doc?.path) continue;
        if (!doc.inInbox && !doc.isSystem && doc.folder === addFilesTargetFolder) continue;
        if (!merged.has(doc.path)) {
          merged.set(doc.path, normalizeCandidate(doc, doc.inInbox ? 'inbox' : (doc.isSystem ? 'system' : 'folders')));
        }
      }
    }
    return Array.from(merged.values());
  })();

  const filteredExistingCandidates = baseAppCandidates.filter((item) => {
    if (addFilesScope === 'all') return true;
    return item._sourceType === addFilesScope;
  });

  const handleConfirmAddFilesToFolder = async (e) => {
    e.preventDefault();
    if (!addFilesTargetFolder || addFilesSubmitting) return;

    if (addFilesPcList.length === 0 && addFilesSelectedDocs.length === 0) return;

    setAddFilesSubmitting(true);
    try {
      if (addFilesSelectedDocs.length > 0 && onMoveDocumentsBatch) {
        await onMoveDocumentsBatch(addFilesSelectedDocs, addFilesTargetFolder);
      }

      if (addFilesPcList.length > 0) {
        const payload = await Promise.all(
          addFilesPcList.map(async (f) => ({
            fileName: f.name,
            base64: await fileToBase64(f)
          }))
        );
        await onUploadFiles(payload, addFilesTargetFolder);
      }

      setAddFilesTargetFolder(null);
      setAddFilesJustCreated(false);
      setAddFilesPcList([]);
      setAddFilesSelectedDocs([]);
      setAddFilesExistingFilter('');
      setAddFilesSearchResults(null);
    } finally {
      setAddFilesSubmitting(false);
    }
  };

  const handleFolderSubmit = async (e) => {
    e.preventDefault();
    const trimmed = newFolderName.trim();
    if (!trimmed || creatingFolderLoading) return;

    setCreatingFolderLoading(true);
    setCreateFolderError('');
    try {
      const res = await onCreateFolder(trimmed);
      if (res?.success) {
        const createdName = res.folderName || trimmed;
        setNewFolderName('');
        setIsCreatingFolder(false);
        setSelectedFolder(createdName);
        openAddFilesModal(createdName, true);
      } else {
        setCreateFolderError(res?.error || 'No se pudo crear la carpeta.');
      }
    } finally {
      setCreatingFolderLoading(false);
    }
  };

  const openRenameModal = (folderName, e) => {
    e.stopPropagation();
    setRenamingFolder(folderName);
    setRenameFolderInput(folderName);
  };

  const handleRenameSubmit = async (e) => {
    e.preventDefault();
    if (!renamingFolder || !renameFolderInput.trim()) return;
    const ok = await onRenameFolder(renamingFolder, renameFolderInput.trim());
    if (ok) {
      if (selectedFolder === renamingFolder) {
        setSelectedFolder(renameFolderInput.trim());
      }
      setRenamingFolder(null);
    }
  };

  // Preparar subida de archivos (soporte binario base64 para .doc, .docx, .pdf, etc.)
  const openUploadModalWithFiles = (fileList) => {
    const files = Array.from(fileList || []);
    if (files.length === 0) return;

    setPendingUploadFiles(files);
    if (selectedFolder !== 'all') {
      setUploadTargetMode('existing');
      setUploadExistingFolder(selectedFolder);
    } else if (folders.length > 0) {
      setUploadTargetMode('existing');
      setUploadExistingFolder(folders[0].name);
    } else {
      setUploadTargetMode('new');
    }
    setUploadNewFolderName('');
    setUploadModalOpen(true);
  };

  const handleFileInputChange = (e) => {
    openUploadModalWithFiles(e.target.files);
    e.target.value = '';
  };

  const handleConfirmFileUpload = async (e) => {
    e.preventDefault();
    if (pendingUploadFiles.length === 0) return;

    let targetFolder = '';
    if (uploadTargetMode === 'existing') {
      targetFolder = uploadExistingFolder;
    } else if (uploadTargetMode === 'new') {
      targetFolder = uploadNewFolderName.trim();
      if (!targetFolder) return;
    } else {
      targetFolder = '__INBOX__';
    }

    const payload = await Promise.all(
      pendingUploadFiles.map(async (f) => ({
        fileName: f.name,
        base64: await fileToBase64(f)
      }))
    );

    await onUploadFiles(payload, targetFolder);
    setUploadModalOpen(false);
    setPendingUploadFiles([]);
  };

  // Manejo de subida de carpeta completa desde la PC con nombre asignable por el usuario
  const handleFolderUploadChange = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const firstPath = files[0].webkitRelativePath || files[0].name;
    const defaultFolderName = firstPath.split('/')[0] || 'Carpeta_Subida';

    setFolderUploadDraft(files);
    setFolderUploadCustomName(defaultFolderName);
    e.target.value = '';
  };

  const handleConfirmFolderUpload = async (e) => {
    e.preventDefault();
    if (!folderUploadDraft || !folderUploadCustomName.trim()) return;

    const processedFiles = await Promise.all(
      folderUploadDraft.map(async (f) => ({
        name: f.name,
        relativePath: f.webkitRelativePath || f.name,
        base64: await fileToBase64(f)
      }))
    );

    await onUploadFolder(folderUploadCustomName.trim(), processedFiles);
    setFolderUploadDraft(null);
    setFolderUploadCustomName('');
  };

  // Drag and Drop para subir cualquier formato de documento
  const handleDrop = (e) => {
    e.preventDefault();
    setIsDragging(false);
    if (addFilesTargetFolder) return;
    if (e.dataTransfer?.files?.length > 0) {
      openUploadModalWithFiles(e.dataTransfer.files);
    }
  };

  const openMoveModal = (doc) => {
    setMovingDoc(doc);
    const otherFolder = folders.find(f => f.name !== doc.folder)?.name || (folders[0]?.name || '');
    setMoveTargetMode(otherFolder ? 'existing' : 'new');
    setMoveExistingFolder(otherFolder);
    setMoveNewFolderName('');
  };

  const handleConfirmMove = async (e) => {
    e.preventDefault();
    if (!movingDoc) return;
    const targetFolder = moveTargetMode === 'new' ? moveNewFolderName.trim() : moveExistingFolder;
    if (!targetFolder) return;

    await onMoveDocument(movingDoc.id, movingDoc.path, targetFolder, movingDoc.originalName);
    setMovingDoc(null);
  };

  const displayedItems = searchTerm.trim() && centralSearchResults !== null
    ? centralSearchResults.map(r => ({
      ...r.document,
      _snippet: r.bestSnippet?.snippet,
      _score: r.score
    }))
    : (selectedFolder === '__SYSTEM__'
      ? systemDocuments
      : documents.filter(doc => selectedFolder === 'all' || doc.folder === selectedFolder));

  return (
    <div
      className="explorer-view"
      onDragOver={(e) => {
        e.preventDefault();
        if (!addFilesTargetFolder) {
          setIsDragging(true);
        }
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {/* Inputs ocultos para subida de carpetas y documentos de TODOS los formatos */}
      <input
        type="file"
        ref={folderInputRef}
        webkitdirectory="true"
        directory="true"
        multiple
        style={{ display: 'none' }}
        onChange={handleFolderUploadChange}
      />
      <input
        type="file"
        ref={fileInputRef}
        multiple
        style={{ display: 'none' }}
        onChange={handleFileInputChange}
      />
      <input
        type="file"
        ref={addFilesInputRef}
        multiple
        style={{ display: 'none' }}
        onChange={handleAddFilesPcInputChange}
      />

      {feedbackMsg && (
        <div style={{
          marginBottom: '16px',
          padding: '10px 16px',
          background: 'var(--soft-blue)',
          border: '1px solid var(--border-blue)',
          borderRadius: '8px',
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

      {isDragging && (
        <div style={{
          border: '2px dashed var(--primary-accent)',
          background: 'var(--soft-blue)',
          borderRadius: '12px',
          padding: '24px',
          textAlign: 'center',
          marginBottom: '16px',
          color: 'var(--accent-text)',
          fontWeight: '600'
        }}>
          Suelta aquí tus documentos (.doc, .docx, .pdf, .xls, .ppt, .rtf, .odt, .txt...) para organizarlos en la carpeta que elijas
        </div>
      )}

      {/* Si NO hay carpetas en la PC ni archivos del PC cargados */}
      {folders.length === 0 && systemDocumentsTotal === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '50px 24px', maxWidth: '720px', margin: '40px auto' }}>
          <Folder size={52} color="var(--primary-accent)" style={{ margin: '0 auto 16px auto' }} />
          <h2 style={{ fontSize: '1.3rem', fontWeight: '700', color: 'var(--text-main)', marginBottom: '8px' }}>
            Organiza tus Documentos por Carpetas Personalizadas
          </h2>
          <p style={{ color: 'var(--text-muted)', fontSize: '0.95rem', lineHeight: '1.6', marginBottom: '24px' }}>
            Sube archivos en cualquier formato (.doc, .docx, .pdf, .xls, .xlsx, .ppt, .pptx, .rtf, .odt, .txt, .md, imágenes y más),
            asigna el nombre de carpeta que desees o sube una carpeta completa desde tu PC.
          </p>

          <div style={{ display: 'flex', gap: '12px', justifyContent: 'center', flexWrap: 'wrap' }}>
            <button className="btn-primary" onClick={() => fileInputRef.current?.click()}>
              <Upload size={18} />
              <span>Subir Archivos / Documentos</span>
            </button>
            <button
              className="btn-secondary"
              onClick={() => {
                setCreateFolderError('');
                setIsCreatingFolder(true);
              }}
            >
              <FolderPlus size={18} />
              <span>Crear Carpeta</span>
            </button>
            <button className="btn-secondary" onClick={() => folderInputRef.current?.click()}>
              <Folder size={18} />
              <span>Subir Carpeta desde la PC</span>
            </button>
          </div>
        </div>
      ) : (
        /* Si SÍ hay carpetas en la PC */
        <div className="explorer-layout">
          {/* Panel Lateral */}
          <div className="card" style={{ padding: '20px' }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
              <div style={{ fontWeight: '700', color: 'var(--accent-text)', fontSize: '0.92rem' }}>
                Carpetas ({folders.length})
              </div>
              <button
                className="btn-soft"
                style={{ padding: '4px 8px', fontSize: '0.78rem' }}
                onClick={() => {
                  setCreateFolderError('');
                  setIsCreatingFolder(true);
                }}
                title="Crear nueva carpeta en la PC"
              >
                <Plus size={14} />
                <span>Nueva</span>
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '4px', marginBottom: '20px' }}>
              <button
                className={`nav-item ${selectedFolder === 'all' ? 'active' : ''}`}
                style={{ width: '100%', fontSize: '0.88rem' }}
                onClick={() => setSelectedFolder('all')}
              >
                <Folder size={16} />
                <span style={{ flex: 1, textAlign: 'left' }}>Carpetas de la app</span>
                <span className="badge badge-gray">{documents.length}</span>
              </button>

              <button
                className={`nav-item ${selectedFolder === '__SYSTEM__' ? 'active' : ''}`}
                style={{ width: '100%', fontSize: '0.88rem' }}
                onClick={() => setSelectedFolder('__SYSTEM__')}
              >
                <HardDrive size={16} color="var(--primary-accent)" />
                <span style={{ flex: 1, textAlign: 'left' }}>Archivos del PC</span>
                <span className="badge badge-gray">{systemDocumentsTotal}</span>
              </button>

              {folders.map(f => (
                <div key={f.name} style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                  <button
                    className={`nav-item ${selectedFolder === f.name ? 'active' : ''}`}
                    style={{ flex: 1, fontSize: '0.88rem', minWidth: 0 }}
                    onClick={() => setSelectedFolder(f.name)}
                  >
                    <Folder size={16} color="var(--primary-accent)" style={{ flexShrink: 0 }} />
                    <span style={{ flex: 1, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {f.name}
                    </span>
                    <span className="badge">{f.count}</span>
                  </button>
                  <button
                    onClick={(e) => openRenameModal(f.name, e)}
                    title={`Renombrar carpeta "${f.name}"`}
                    style={{ padding: '6px', color: 'var(--text-muted)', borderRadius: '6px' }}
                  >
                    <Edit2 size={13} />
                  </button>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '16px', borderTop: '1px solid var(--border-light)' }}>
              <button
                className="btn-primary"
                style={{ width: '100%', fontSize: '0.84rem' }}
                onClick={() => fileInputRef.current?.click()}
                title="Subir archivos (.doc, .docx, .pdf, etc.) a la carpeta que elijas"
              >
                <Upload size={15} />
                <span>Subir Documentos</span>
              </button>

              <button
                className="btn-secondary"
                style={{ width: '100%', fontSize: '0.84rem' }}
                onClick={() => folderInputRef.current?.click()}
                title="Subir una carpeta entera desde tu equipo"
              >
                <FolderPlus size={15} />
                <span>Subir Carpeta</span>
              </button>
            </div>
          </div>

          {/* Área Principal de Documentos */}
          <div style={{ minWidth: 0 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '16px', flexWrap: 'wrap', gap: '12px' }}>
              <div style={{ minWidth: 0, flex: '1 1 240px' }}>
                <h2 style={{ fontSize: '1.35rem', fontWeight: '700', color: 'var(--text-main)', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                  {searchTerm.trim()
                    ? `Búsqueda Centralizada: "${searchTerm.trim()}"`
                    : (selectedFolder === 'all'
                      ? 'Todos los Documentos Organizados'
                      : (selectedFolder === '__SYSTEM__' ? 'Archivos Detectados en el PC' : `Carpeta: ${selectedFolder}`))}
                </h2>
                <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)' }}>
                  {searching
                    ? 'Buscando en el índice centralizado...'
                    : `${displayedItems.length} archivo(s) encontrado(s).`}
                </p>
              </div>

              <div style={{ display: 'flex', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '6px',
                  background: 'var(--bg-muted)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '8px',
                  padding: '6px 10px'
                }}>
                  <Search size={15} color="var(--primary-accent)" />
                  <input
                    type="text"
                    placeholder="Búsqueda centralizada..."
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    style={{
                      border: 'none',
                      outline: 'none',
                      background: 'transparent',
                      color: 'var(--text-main)',
                      fontSize: '0.88rem',
                      width: '210px'
                    }}
                  />
                  {searchTerm && (
                    <button onClick={() => setSearchTerm('')} title="Limpiar búsqueda">
                      <X size={14} color="var(--text-muted)" />
                    </button>
                  )}
                </div>

                {selectedFolder !== 'all' && selectedFolder !== '__SYSTEM__' && (
                  <button
                    type="button"
                    className="btn-primary"
                    style={{ padding: '7px 12px', fontSize: '0.84rem' }}
                    onClick={() => openAddFilesModal(selectedFolder, false)}
                  >
                    <Plus size={15} />
                    <span>Agregar archivos</span>
                  </button>
                )}

                {selectedFolder !== 'all' && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '5px', fontSize: '0.82rem', color: 'var(--text-muted)', cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={searchAllFolders}
                      onChange={(e) => setSearchAllFolders(e.target.checked)}
                    />
                    <span>Buscar en todas las carpetas</span>
                  </label>
                )}
              </div>
            </div>

            {displayedItems.length === 0 ? (
              <div className="card" style={{ textAlign: 'center', padding: '40px 20px', color: 'var(--text-muted)' }}>
                <FileText size={36} color="var(--border-blue)" style={{ margin: '0 auto 12px auto' }} />
                <p>
                  {searchTerm.trim()
                    ? 'No se encontraron documentos que coincidan en el índice centralizado.'
                    : 'Esta carpeta no contiene archivos todavía.'}
                </p>
                {!searchTerm.trim() && (
                  <button
                    className="btn-primary"
                    style={{ marginTop: '14px', fontSize: '0.85rem' }}
                    onClick={() => {
                      if (selectedFolder !== 'all' && selectedFolder !== '__SYSTEM__') {
                        openAddFilesModal(selectedFolder, false);
                      } else {
                        fileInputRef.current?.click();
                      }
                    }}
                  >
                    <Upload size={15} />
                    <span>
                      {selectedFolder !== 'all' && selectedFolder !== '__SYSTEM__'
                        ? 'Seleccionar Archivos para esta Carpeta'
                        : 'Subir Documentos'}
                    </span>
                  </button>
                )}
              </div>
            ) : (
              <div className="card" style={{ padding: '0', overflowX: 'auto', maxWidth: '100%' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', fontSize: '0.88rem' }}>
                  <thead>
                    <tr style={{ background: 'var(--bg-muted)', borderBottom: '1px solid var(--border-light)', color: 'var(--text-muted)', fontWeight: '600' }}>
                      <th style={{ padding: '12px 16px' }}>Nombre del Documento</th>
                      <th style={{ padding: '12px 16px' }}>Formato</th>
                      <th style={{ padding: '12px 16px' }}>Carpeta</th>
                      <th style={{ padding: '12px 16px' }}>Tamaño</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedItems.map((doc, idx) => (
                      <tr key={doc.id || idx} style={{ borderBottom: '1px solid var(--border-light)' }}>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                            <button
                              type="button"
                              className="btn-secondary"
                              style={{
                                padding: '5px',
                                flexShrink: 0,
                                color: copiedPath === doc.path ? '#16a34a' : 'var(--text-muted)',
                                borderColor: copiedPath === doc.path ? '#86efac' : undefined
                              }}
                              onClick={() => handleCopyPath(doc.path)}
                              title={copiedPath === doc.path ? 'Dirección copiada' : `Copiar dirección: ${doc.path}`}
                              aria-label="Copiar dirección"
                            >
                              {copiedPath === doc.path ? <Check size={14} /> : <Copy size={14} />}
                            </button>
                            <FileText size={17} color="var(--primary-accent)" style={{ flexShrink: 0 }} />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <div style={{ fontWeight: '600', color: 'var(--text-main)', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>{doc.originalName}</div>
                              {doc._snippet && (
                                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: '2px', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                                  "{doc._snippet}"
                                </div>
                              )}
                            </div>
                          </div>
                        </td>

                        <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>
                          <span className="badge badge-gray">
                            {getFormatLabel(doc.originalName, doc.extension)}
                          </span>
                        </td>

                        <td style={{ padding: '12px 16px' }}>
                          <span className={`badge ${doc.inInbox ? 'badge-amber' : ''}`} style={{ maxWidth: '220px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', display: 'inline-block' }} title={doc.folder}>
                            {doc.folder}
                          </span>
                        </td>

                        <td style={{ padding: '12px 16px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                          {((doc.size || 0) / 1024).toFixed(1)} KB
                        </td>

                        <td style={{ padding: '12px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                          <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', flexWrap: 'nowrap' }}>
                            <button
                              className="btn-primary"
                              style={{ padding: '6px 8px' }}
                              onClick={() => onOpenFile(doc.path)}
                              title="Ver documento"
                              aria-label="Ver documento"
                            >
                              <ExternalLink size={15} />
                            </button>
                            <button
                              className="btn-secondary"
                              style={{ padding: '6px 8px' }}
                              onClick={() => onRevealFolder(doc.path)}
                              title="Abrir carpeta"
                              aria-label="Abrir carpeta"
                            >
                              <FolderOpen size={15} />
                            </button>
                            <button
                              className="btn-secondary"
                              style={{ padding: '6px 8px' }}
                              onClick={() => openMoveModal(doc)}
                              title="Mover de carpeta"
                              aria-label="Mover de carpeta"
                            >
                              <ArrowRightLeft size={15} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Subir Documentos (todos los formatos) y asignar carpeta */}
      {uploadModalOpen && (
        <div className="modal-overlay" onClick={() => setUploadModalOpen(false)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '560px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Upload size={20} color="var(--primary-accent)" />
                <h3 className="modal-title">Subir Documentos y Asignar Carpeta</h3>
              </div>
              <button onClick={() => setUploadModalOpen(false)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleConfirmFileUpload}>
              <div style={{ marginBottom: '16px' }}>
                <div style={{ fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-muted)', marginBottom: '8px' }}>
                  Archivos seleccionados ({pendingUploadFiles.length}):
                </div>
                <div style={{
                  maxHeight: '140px',
                  overflowY: 'auto',
                  background: 'var(--bg-subtle)',
                  border: '1px solid var(--border-light)',
                  borderRadius: '8px',
                  padding: '8px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '6px'
                }}>
                  {pendingUploadFiles.map((f, idx) => (
                    <div key={idx} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.84rem', gap: '8px', minWidth: 0 }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, flex: 1 }}>
                        {f.name}
                      </span>
                      <span className="badge badge-gray" style={{ flexShrink: 0 }}>
                        {getFormatLabel(f.name)} · {(f.size / 1024).toFixed(1)} KB
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-muted)', marginBottom: '8px' }}>
                  ¿Dónde deseas organizar estos documentos?
                </label>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                  {folders.length > 0 && (
                    <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                      <input
                        type="radio"
                        name="uploadTargetMode"
                        checked={uploadTargetMode === 'existing'}
                        onChange={() => setUploadTargetMode('existing')}
                      />
                      <span>En una carpeta existente</span>
                    </label>
                  )}

                  {uploadTargetMode === 'existing' && folders.length > 0 && (
                    <select
                      value={uploadExistingFolder}
                      onChange={(e) => setUploadExistingFolder(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-subtle)',
                        color: 'var(--text-main)'
                      }}
                    >
                      {folders.map(f => (
                        <option key={f.name} value={f.name}>{f.name}</option>
                      ))}
                    </select>
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="uploadTargetMode"
                      checked={uploadTargetMode === 'new'}
                      onChange={() => setUploadTargetMode('new')}
                    />
                    <span>Crear / asignar nuevo nombre de carpeta</span>
                  </label>

                  {uploadTargetMode === 'new' && (
                    <input
                      type="text"
                      placeholder="Nombre asignado a la carpeta (ej. Contratos_2026, Tesis)"
                      value={uploadNewFolderName}
                      onChange={(e) => setUploadNewFolderName(e.target.value)}
                      style={{
                        width: '100%',
                        padding: '8px 12px',
                        borderRadius: '8px',
                        border: '1px solid var(--border-light)',
                        background: 'var(--bg-subtle)',
                        color: 'var(--text-main)'
                      }}
                      autoFocus
                    />
                  )}

                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="uploadTargetMode"
                      checked={uploadTargetMode === 'inbox'}
                      onChange={() => setUploadTargetMode('inbox')}
                    />
                    <span>Enviar a Bandeja de Entrada (Inbox) para sugerencia IA</span>
                  </label>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-secondary" onClick={() => setUploadModalOpen(false)}>
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={uploadTargetMode === 'new' && !uploadNewFolderName.trim()}
                >
                  Subir y Organizar
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Confirmar nombre asignado al subir carpeta */}
      {folderUploadDraft && (
        <div className="modal-overlay" onClick={() => setFolderUploadDraft(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FolderPlus size={20} color="var(--primary-accent)" />
                <h3 className="modal-title">Asignar Nombre a la Carpeta Subida</h3>
              </div>
              <button onClick={() => setFolderUploadDraft(null)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleConfirmFolderUpload}>
              <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
                Se subirán <strong>{folderUploadDraft.length} archivo(s)</strong>. Asigna el nombre con el que deseas organizar esta carpeta en la app:
              </p>

              <input
                type="text"
                value={folderUploadCustomName}
                onChange={(e) => setFolderUploadCustomName(e.target.value)}
                placeholder="Nombre de la carpeta..."
                style={{
                  width: '100%',
                  padding: '8px 12px',
                  borderRadius: '8px',
                  border: '1px solid var(--border-light)',
                  background: 'var(--bg-subtle)',
                  color: 'var(--text-main)',
                  marginBottom: '16px'
                }}
                autoFocus
              />

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-secondary" onClick={() => setFolderUploadDraft(null)}>
                  Cancelar
                </button>
                <button type="submit" className="btn-primary" disabled={!folderUploadCustomName.trim()}>
                  Guardar Carpeta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Crear Carpeta */}
      {isCreatingFolder && (
        <div
          className="modal-overlay"
          onClick={() => {
            if (!creatingFolderLoading) {
              setIsCreatingFolder(false);
              setCreateFolderError('');
            }
          }}
        >
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <FolderPlus size={20} color="var(--primary-accent)" />
                <h3 className="modal-title">Crear Carpeta en la PC</h3>
              </div>
              <button
                onClick={() => {
                  if (!creatingFolderLoading) {
                    setIsCreatingFolder(false);
                    setCreateFolderError('');
                  }
                }}
              >
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleFolderSubmit}>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-muted)', marginBottom: '6px' }}>
                  Nombre de la Carpeta (ej. Apuntes_Sistemas, Tesis, Facturas)
                </label>
                <input
                  type="text"
                  placeholder="Escribe el nombre de la carpeta..."
                  value={newFolderName}
                  onChange={(e) => {
                    setNewFolderName(e.target.value);
                    if (createFolderError) setCreateFolderError('');
                  }}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: 'var(--bg-subtle)',
                    color: 'var(--text-main)',
                    border: `1px solid ${createFolderError ? '#ef4444' : 'var(--border-light)'}`
                  }}
                  autoFocus
                />
                {createFolderError && (
                  <p style={{ color: 'var(--danger-text)', fontSize: '0.82rem', marginTop: '6px' }}>
                    {createFolderError}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={creatingFolderLoading}
                  onClick={() => {
                    setIsCreatingFolder(false);
                    setCreateFolderError('');
                  }}
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={!newFolderName.trim() || creatingFolderLoading}
                >
                  {creatingFolderLoading ? 'Creando...' : 'Crear Carpeta'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Seleccionar archivos para agregar a la carpeta (después de crearla o al agregar archivos) */}
      {addFilesTargetFolder && (
        <div className="modal-overlay" onClick={closeAddFilesModal}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '620px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0, flex: 1 }}>
                <FolderPlus size={20} color="var(--primary-accent)" style={{ flexShrink: 0 }} />
                <h3 className="modal-title" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={`Agregar Archivos a "${addFilesTargetFolder}"`}>
                  Agregar Archivos a "{addFilesTargetFolder}"
                </h3>
              </div>
              <button onClick={closeAddFilesModal} disabled={addFilesSubmitting}>
                <X size={20} />
              </button>
            </div>

            {addFilesJustCreated && (
              <div style={{
                marginBottom: '16px',
                padding: '10px 14px',
                background: 'var(--success-bg)',
                border: '1px solid var(--success-border)',
                borderRadius: '8px',
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                color: 'var(--success-text)',
                fontSize: '0.88rem'
              }}>
                <CheckCircle2 size={16} style={{ flexShrink: 0 }} />
                <span style={{ minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                  Carpeta <strong>{addFilesTargetFolder}</strong> creada correctamente. Selecciona los archivos que deseas agregarle.
                </span>
              </div>
            )}

            <div style={{ display: 'flex', gap: '8px', marginBottom: '14px', borderBottom: '1px solid var(--border-light)', paddingBottom: '10px', flexWrap: 'wrap' }}>
              <button
                type="button"
                className={addFilesTab === 'app' ? 'btn-primary' : 'btn-secondary'}
                style={{ fontSize: '0.84rem', padding: '7px 14px' }}
                onClick={() => setAddFilesTab('app')}
              >
                <Folder size={14} />
                <span>
                  Archivos en la app ({addFilesSelectedDocs.length}/{localAppCandidates.length})
                </span>
              </button>
              <button
                type="button"
                className={addFilesTab === 'pc' ? 'btn-primary' : 'btn-secondary'}
                style={{ fontSize: '0.84rem', padding: '7px 14px' }}
                onClick={() => setAddFilesTab('pc')}
              >
                <Upload size={14} />
                <span>Cargar desde el sistema ({addFilesPcList.length})</span>
              </button>
            </div>

            <form onSubmit={handleConfirmAddFilesToFolder}>
              {addFilesTab === 'app' ? (
                <div style={{ marginBottom: '18px' }}>
                  <p style={{ fontSize: '0.82rem', color: 'var(--text-muted)', marginBottom: '10px', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                    Selecciona los archivos ya indexados por el agente (Inbox, otras carpetas o archivos del PC) para moverlos dentro de <strong>{addFilesTargetFolder}</strong> sin salir de la app.
                  </p>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' }}>
                    {[
                      { id: 'all', label: `Todos (${localAppCandidates.length})` },
                      { id: 'inbox', label: `Inbox (${inboxCandidatesCount})` },
                      { id: 'folders', label: `Otras carpetas (${folderCandidatesCount})` },
                      { id: 'system', label: `Archivos del PC (${systemCandidatesCount})` }
                    ].map(pill => (
                      <button
                        key={pill.id}
                        type="button"
                        onClick={() => setAddFilesScope(pill.id)}
                        className={addFilesScope === pill.id ? 'btn-soft' : 'btn-secondary'}
                        style={{
                          padding: '4px 10px',
                          fontSize: '0.78rem',
                          borderColor: addFilesScope === pill.id ? '#60a5fa' : 'var(--border-light)'
                        }}
                      >
                        {pill.label}
                      </button>
                    ))}
                  </div>

                  <div style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '6px',
                    background: 'var(--bg-subtle)',
                    border: '1px solid var(--border-light)',
                    borderRadius: '8px',
                    padding: '6px 10px',
                    marginBottom: '10px'
                  }}>
                    <Search size={15} color="var(--primary-accent)" />
                    <input
                      type="text"
                      placeholder="Buscar archivos en toda la app y el PC por nombre, carpeta o contenido..."
                      value={addFilesExistingFilter}
                      onChange={(e) => setAddFilesExistingFilter(e.target.value)}
                      style={{ border: 'none', outline: 'none', background: 'transparent', color: 'var(--text-main)', fontSize: '0.86rem', width: '100%' }}
                    />
                    {addFilesExistingFilter && (
                      <button type="button" onClick={() => setAddFilesExistingFilter('')}>
                        <X size={14} color="var(--text-muted)" />
                      </button>
                    )}
                  </div>

                  {filteredExistingCandidates.length === 0 ? (
                    <div style={{
                      padding: '24px 16px',
                      textAlign: 'center',
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-light)',
                      borderRadius: '8px',
                      color: 'var(--text-muted)',
                      fontSize: '0.86rem'
                    }}>
                      {addFilesSearching
                        ? 'Buscando en el índice del agente...'
                        : 'No hay archivos disponibles con ese filtro dentro de la app.'}
                    </div>
                  ) : (
                    <div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '6px', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        <span>
                          {addFilesSearching
                            ? 'Buscando más coincidencias en el índice...'
                            : `${filteredExistingCandidates.length} archivo(s) disponible(s)`}
                        </span>
                        <div style={{ display: 'flex', gap: '8px' }}>
                          <button
                            type="button"
                            style={{ color: 'var(--accent-text)', fontWeight: '600' }}
                            onClick={() => {
                              setAddFilesSelectedDocs((prev) => {
                                const map = new Map(prev.map(d => [d.path, d]));
                                filteredExistingCandidates.forEach(item => map.set(item.path, item));
                                return Array.from(map.values());
                              });
                            }}
                          >
                            Seleccionar visibles
                          </button>
                          {addFilesSelectedDocs.length > 0 && (
                            <button
                              type="button"
                              style={{ color: 'var(--text-muted)' }}
                              onClick={() => setAddFilesSelectedDocs([])}
                            >
                              Limpiar selección
                            </button>
                          )}
                        </div>
                      </div>

                      <div style={{
                        maxHeight: '240px',
                        overflowY: 'auto',
                        border: '1px solid var(--border-light)',
                        borderRadius: '8px',
                        background: 'var(--bg-subtle)'
                      }}>
                        {filteredExistingCandidates.map((item) => {
                          const checked = addFilesSelectedDocs.some(d => d.path === item.path);
                          return (
                            <label
                              key={item.path || item.id}
                              style={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: '10px',
                                padding: '9px 12px',
                                borderBottom: '1px solid var(--border-light)',
                                cursor: 'pointer',
                                background: checked ? 'var(--soft-blue)' : 'transparent',
                                fontSize: '0.85rem'
                              }}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleExistingFileSelection(item)}
                              />
                              <FileText size={15} color="var(--primary-accent)" style={{ flexShrink: 0 }} />
                              <div style={{ flex: 1, minWidth: 0 }}>
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: '500', color: 'var(--text-main)' }}>
                                  {item.originalName}
                                </div>
                                <div style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: '0.74rem', color: 'var(--text-muted)' }} title={item.path}>
                                  {item.path}
                                </div>
                              </div>
                              <span className="badge badge-gray" style={{ flexShrink: 0 }}>
                                {getFormatLabel(item.originalName, item.extension)}
                              </span>
                              <span
                                className={`badge ${item._sourceType === 'inbox' ? 'badge-amber' : (item._sourceType === 'system' ? 'badge-gray' : '')}`}
                                style={{ flexShrink: 0 }}
                              >
                                {item._sourceLabel}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ marginBottom: '18px' }}>
                  <div
                    onDragOver={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setAddFilesDragging(true);
                    }}
                    onDragLeave={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setAddFilesDragging(false);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setAddFilesDragging(false);
                      if (e.dataTransfer?.files?.length > 0) {
                        appendPcFilesToAddModal(e.dataTransfer.files);
                      }
                    }}
                    style={{
                      border: `2px dashed ${addFilesDragging ? 'var(--primary-accent)' : 'var(--border-light)'}`,
                      background: addFilesDragging ? 'var(--soft-blue)' : 'var(--bg-subtle)',
                      borderRadius: '10px',
                      padding: '22px 16px',
                      textAlign: 'center',
                      marginBottom: '14px'
                    }}
                  >
                    <Upload size={26} color="var(--primary-accent)" style={{ margin: '0 auto 8px auto' }} />
                    <p style={{ fontSize: '0.88rem', color: 'var(--text-muted)', marginBottom: '12px' }}>
                      Opción adicional: arrastra archivos aquí o selecciónalos desde el explorador del sistema (.pdf, .doc, .docx, .xls, .txt, imágenes...)
                    </p>
                    <button
                      type="button"
                      className="btn-primary"
                      style={{ fontSize: '0.85rem' }}
                      onClick={() => addFilesInputRef.current?.click()}
                    >
                      <Upload size={15} />
                      <span>
                        {addFilesPcList.length > 0 ? 'Agregar más archivos' : 'Cargar desde el sistema'}
                      </span>
                    </button>
                  </div>

                  {addFilesPcList.length > 0 && (
                    <div style={{
                      maxHeight: '180px',
                      overflowY: 'auto',
                      background: 'var(--bg-subtle)',
                      border: '1px solid var(--border-light)',
                      borderRadius: '8px',
                      padding: '8px 12px',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '6px'
                    }}>
                      {addFilesPcList.map((f, idx) => (
                        <div key={`${f.name}_${f.size}_${idx}`} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', fontSize: '0.84rem', minWidth: 0 }}>
                          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: 1, minWidth: 0 }}>
                            {f.name}
                          </span>
                          <span className="badge badge-gray" style={{ flexShrink: 0 }}>
                            {getFormatLabel(f.name)} · {(f.size / 1024).toFixed(1)} KB
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemovePcFileFromAddModal(idx)}
                            title="Quitar archivo"
                            style={{ color: 'var(--text-muted)', padding: '2px' }}
                          >
                            <X size={14} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                <span style={{ fontSize: '0.82rem', color: 'var(--text-muted)' }}>
                  {addFilesPcList.length + addFilesSelectedDocs.length} archivo(s) seleccionado(s)
                </span>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={closeAddFilesModal}
                    disabled={addFilesSubmitting}
                  >
                    {addFilesJustCreated ? 'Omitir por ahora' : 'Cancelar'}
                  </button>
                  <button
                    type="submit"
                    className="btn-primary"
                    style={{ maxWidth: '280px' }}
                    disabled={addFilesSubmitting || (addFilesPcList.length + addFilesSelectedDocs.length === 0)}
                    title={`Agregar a "${addFilesTargetFolder}"`}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {addFilesSubmitting
                        ? 'Agregando...'
                        : `Agregar a "${addFilesTargetFolder}"`}
                    </span>
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Renombrar Carpeta */}
      {renamingFolder && (
        <div className="modal-overlay" onClick={() => setRenamingFolder(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '460px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Edit2 size={18} color="var(--primary-accent)" />
                <h3 className="modal-title">Renombrar Carpeta</h3>
              </div>
              <button onClick={() => setRenamingFolder(null)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleRenameSubmit}>
              <div style={{ marginBottom: '16px' }}>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-muted)', marginBottom: '6px', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                  Nuevo nombre para "{renamingFolder}"
                </label>
                <input
                  type="text"
                  value={renameFolderInput}
                  onChange={(e) => setRenameFolderInput(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    background: 'var(--bg-subtle)',
                    color: 'var(--text-main)',
                    border: '1px solid var(--border-light)'
                  }}
                  autoFocus
                />
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-secondary" onClick={() => setRenamingFolder(null)}>
                  Cancelar
                </button>
                <button type="submit" className="btn-primary" disabled={!renameFolderInput.trim()}>
                  Guardar Nombre
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Mover Documento a otra carpeta */}
      {movingDoc && (
        <div className="modal-overlay" onClick={() => setMovingDoc(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '480px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <ArrowRightLeft size={18} color="var(--primary-accent)" />
                <h3 className="modal-title">Mover de Carpeta</h3>
              </div>
              <button onClick={() => setMovingDoc(null)}>
                <X size={20} />
              </button>
            </div>

            <form onSubmit={handleConfirmMove}>
              <p style={{ fontSize: '0.86rem', color: 'var(--text-muted)', marginBottom: '14px', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                Documento: <strong style={{ color: 'var(--text-main)' }}>{movingDoc.originalName}</strong>
              </p>

              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', marginBottom: '18px' }}>
                {folders.length > 0 && (
                  <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="moveTargetMode"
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
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      border: '1px solid var(--border-light)',
                      background: 'var(--bg-subtle)',
                      color: 'var(--text-main)'
                    }}
                  >
                    {folders.map(f => (
                      <option key={f.name} value={f.name}>{f.name}</option>
                    ))}
                  </select>
                )}

                <label style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.88rem', cursor: 'pointer' }}>
                  <input
                    type="radio"
                    name="moveTargetMode"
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
                    style={{
                      width: '100%',
                      padding: '8px 12px',
                      borderRadius: '8px',
                      background: 'var(--bg-subtle)',
                      color: 'var(--text-main)',
                      border: '1px solid var(--border-light)'
                    }}
                    autoFocus
                  />
                )}
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
                <button type="button" className="btn-secondary" onClick={() => setMovingDoc(null)}>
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
