import React, { useState, useRef } from 'react';
import {
  Inbox,
  Check,
  Edit2,
  Trash2,
  FileText,
  Upload,
  ExternalLink,
  ArrowRightLeft,
  X,
  Copy,
  CheckCircle2
} from 'lucide-react';
import { fileToBase64, getFormatLabel } from '../utils/fileUpload';

export default function InboxView({
  inboxItems,
  folders,
  onAcceptInbox,
  onIgnoreInbox,
  onOpenFile,
  onUploadFiles,
  feedbackMsg
}) {
  const [editingItem, setEditingItem] = useState(null);
  const [selectedTargetFolder, setSelectedTargetFolder] = useState('');
  const [customNewFolderName, setCustomNewFolderName] = useState('');
  const [customFileName, setCustomFileName] = useState('');
  const [copiedPath, setCopiedPath] = useState(null);

  const inboxUploadRef = useRef(null);

  const handleInboxUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0 || !onUploadFiles) return;
    const payload = await Promise.all(
      files.map(async (f) => ({
        fileName: f.name,
        base64: await fileToBase64(f)
      }))
    );
    await onUploadFiles(payload, '__INBOX__');
    e.target.value = '';
  };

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
      // Ignorar si el portapapeles no está disponible
    }
  };

  const handleStartEdit = (item) => {
    setEditingItem(item);
    const suggested = item.suggestion?.suggestedFolder || '';
    const existsInFolders = folders.some(f => f.name === suggested);

    if (existsInFolders) {
      setSelectedTargetFolder(suggested);
      setCustomNewFolderName('');
    } else if (folders.length > 0 && !suggested) {
      setSelectedTargetFolder(folders[0].name);
      setCustomNewFolderName('');
    } else {
      setSelectedTargetFolder('__NEW__');
      setCustomNewFolderName(suggested || 'General');
    }

    setCustomFileName(item.suggestion?.proposedName || item.originalName);
  };

  const handleConfirmEdit = () => {
    if (!editingItem) return;
    const finalFolder = selectedTargetFolder === '__NEW__' ? customNewFolderName.trim() : selectedTargetFolder;
    if (!finalFolder) return;

    onAcceptInbox(editingItem.id, finalFolder, customFileName.trim() || editingItem.originalName);
    setEditingItem(null);
  };

  return (
    <div className="inbox-view">
      <input
        type="file"
        ref={inboxUploadRef}
        multiple
        style={{ display: 'none' }}
        onChange={handleInboxUpload}
      />

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px', marginBottom: '20px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '4px' }}>
            <h2 style={{ fontSize: '1.4rem', fontWeight: '700', color: 'var(--text-main)' }}>
              Bandeja de Entrada
            </h2>
            <span className="badge">{inboxItems.length} archivo(s)</span>
          </div>
          <p style={{ fontSize: '0.9rem', color: 'var(--text-muted)' }}>
            Archivos pendientes por organizar en carpetas.
          </p>
        </div>

        {onUploadFiles && (
          <button className="btn-primary" onClick={() => inboxUploadRef.current?.click()}>
            <Upload size={16} />
            <span>Subir Archivos al Inbox</span>
          </button>
        )}
      </div>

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

      {inboxItems.length === 0 ? (
        <div className="card" style={{ textAlign: 'center', padding: '52px 24px' }}>
          <Inbox size={48} color="var(--primary-accent)" style={{ margin: '0 auto 16px auto' }} />
          <h3 style={{ fontSize: '1.15rem', fontWeight: '700', color: 'var(--text-main)', marginBottom: '8px' }}>
            Bandeja de Entrada Limpia
          </h3>
          <p style={{ color: 'var(--text-muted)', maxWidth: '440px', margin: '0 auto 18px auto' }}>
            No hay archivos pendientes. Todos tus documentos están organizados en sus respectivas carpetas.
          </p>
          {onUploadFiles && (
            <button className="btn-soft" onClick={() => inboxUploadRef.current?.click()}>
              <Upload size={16} />
              <span>Subir Archivos</span>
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
                <th style={{ padding: '12px 16px' }}>Carpeta Sugerida</th>
                <th style={{ padding: '12px 16px' }}>Tamaño</th>
                <th style={{ padding: '12px 16px', textAlign: 'right' }}>Acciones</th>
              </tr>
            </thead>
            <tbody>
              {inboxItems.map(item => (
                <tr key={item.id} style={{ borderBottom: '1px solid var(--border-light)' }}>
                  <td style={{ padding: '12px 16px' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <button
                        type="button"
                        className="btn-secondary"
                        style={{
                          padding: '5px',
                          flexShrink: 0,
                          color: copiedPath === item.path ? '#16a34a' : 'var(--text-muted)',
                          borderColor: copiedPath === item.path ? '#86efac' : undefined
                        }}
                        onClick={() => handleCopyPath(item.path)}
                        title={copiedPath === item.path ? 'Dirección copiada' : `Copiar dirección: ${item.path}`}
                        aria-label="Copiar dirección"
                      >
                        {copiedPath === item.path ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                      <FileText size={17} color="var(--primary-accent)" style={{ flexShrink: 0 }} />
                      <span style={{ fontWeight: '600', color: 'var(--text-main)', minWidth: 0, overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                        {item.originalName}
                      </span>
                    </div>
                  </td>

                  <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>
                    <span className="badge badge-gray">
                      {getFormatLabel(item.originalName, item.extension)}
                    </span>
                  </td>

                  <td style={{ padding: '12px 16px', whiteSpace: 'nowrap' }}>
                    <span
                      className={`badge ${item.suggestion?.isFolderNew ? 'badge-amber' : ''}`}
                      title={item.suggestion?.reasoning || ''}
                    >
                      {item.suggestion?.suggestedFolder || 'Sin carpeta'}
                    </span>
                  </td>

                  <td style={{ padding: '12px 16px', color: 'var(--text-muted)', whiteSpace: 'nowrap' }}>
                    {((item.size || 0) / 1024).toFixed(1)} KB
                  </td>

                  <td style={{ padding: '12px 16px', textAlign: 'right', whiteSpace: 'nowrap' }}>
                    <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center', flexWrap: 'nowrap' }}>
                      <button
                        className="btn-primary"
                        style={{ padding: '6px 8px' }}
                        onClick={() => onOpenFile(item.path)}
                        title="Ver documento"
                        aria-label="Ver documento"
                      >
                        <ExternalLink size={15} />
                      </button>

                      <button
                        className="btn-secondary"
                        style={{ padding: '6px 8px' }}
                        onClick={() => handleStartEdit(item)}
                        title="Cambiar ruta"
                        aria-label="Cambiar ruta"
                      >
                        <ArrowRightLeft size={15} />
                      </button>

                      <button
                        className="btn-soft"
                        style={{ padding: '6px 8px' }}
                        onClick={() => onAcceptInbox(item.id, item.suggestion?.suggestedFolder, item.suggestion?.proposedName)}
                        title="Aceptar sugerencia"
                        aria-label="Aceptar sugerencia"
                      >
                        <Check size={15} />
                      </button>

                      <button
                        className="btn-secondary"
                        style={{ padding: '6px 8px', color: 'var(--danger-text)' }}
                        onClick={() => onIgnoreInbox(item.id)}
                        title="Ignorar de la bandeja"
                        aria-label="Ignorar de la bandeja"
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Modal para Cambiar Ruta / Carpeta */}
      {editingItem && (
        <div className="modal-overlay" onClick={() => setEditingItem(null)}>
          <div className="modal-content" onClick={(e) => e.stopPropagation()} style={{ maxWidth: '520px' }}>
            <div className="modal-header">
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <Edit2 size={18} color="var(--primary-accent)" />
                <h3 className="modal-title">Cambiar Ruta del Documento</h3>
              </div>
              <button onClick={() => setEditingItem(null)} aria-label="Cerrar" style={{ color: 'var(--text-muted)' }}>
                <X size={20} />
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '14px', marginBottom: '20px' }}>
              <div style={{ background: 'var(--bg-muted)', border: '1px solid var(--border-light)', padding: '10px 12px', borderRadius: '8px', fontSize: '0.86rem', color: 'var(--text-main)', overflowWrap: 'anywhere', wordBreak: 'break-word' }}>
                Documento: <strong>{editingItem.originalName}</strong>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  Seleccionar Carpeta Destino en la PC
                </label>
                <select
                  value={selectedTargetFolder}
                  onChange={(e) => setSelectedTargetFolder(e.target.value)}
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
                    <option key={f.name} value={f.name}>Carpeta existente: {f.name}</option>
                  ))}
                  <option value="__NEW__">+ Crear nueva carpeta en la PC...</option>
                </select>
              </div>

              {selectedTargetFolder === '__NEW__' && (
                <div>
                  <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-muted)', marginBottom: '4px' }}>
                    Nombre de la Nueva Carpeta
                  </label>
                  <input
                    type="text"
                    placeholder="Escribe el nombre de la nueva carpeta..."
                    value={customNewFolderName}
                    onChange={(e) => setCustomNewFolderName(e.target.value)}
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
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.85rem', fontWeight: '600', color: 'var(--text-muted)', marginBottom: '4px' }}>
                  Nombre del Archivo en la Carpeta
                </label>
                <input
                  type="text"
                  value={customFileName}
                  onChange={(e) => setCustomFileName(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '8px 12px',
                    borderRadius: '8px',
                    border: '1px solid var(--border-light)',
                    background: 'var(--bg-subtle)',
                    color: 'var(--text-main)',
                    fontFamily: 'monospace'
                  }}
                />
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
              <button className="btn-secondary" onClick={() => setEditingItem(null)}>
                Cancelar
              </button>
              <button
                className="btn-primary"
                onClick={handleConfirmEdit}
                disabled={selectedTargetFolder === '__NEW__' && !customNewFolderName.trim()}
              >
                Confirmar y Mover a Carpeta
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
