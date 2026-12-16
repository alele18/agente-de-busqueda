import React, { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import HomeView from './components/HomeView';
import ExplorerView from './components/ExplorerView';
import InboxView from './components/InboxView';
import SettingsView from './components/SettingsView';
import { fileToBase64 } from './utils/fileUpload';

export default function App() {
  const [activeTab, setActiveTab] = useState('home');
  const [status, setStatus] = useState(null);
  const [documents, setDocuments] = useState([]);
  const [systemDocuments, setSystemDocuments] = useState([]);
  const [systemDocumentsTotal, setSystemDocumentsTotal] = useState(0);
  const [folders, setFolders] = useState([]);
  const [inboxItems, setInboxItems] = useState([]);
  const [auditLog, setAuditLog] = useState([]);

  const [agentResponse, setAgentResponse] = useState(null);
  const [loading, setLoading] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem('docia_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    try {
      localStorage.setItem('docia_theme', theme);
    } catch {
      // Ignorar si localStorage no está disponible
    }
  }, [theme]);

  const showFeedback = (msg) => {
    setFeedbackMsg(msg);
    setTimeout(() => setFeedbackMsg(''), 4500);
  };

  const loadAllData = async () => {
    try {
      const [resStatus, resDocs, resFolders, resInbox, resAudit, resSysDocs] = await Promise.all([
        fetch('/api/status').then(r => r.json()),
        fetch('/api/documents').then(r => r.json()),
        fetch('/api/folders').then(r => r.json()),
        fetch('/api/inbox').then(r => r.json()),
        fetch('/api/audit-log').then(r => r.json()),
        fetch('/api/system-documents?limit=250').then(r => r.json()).catch(() => ({ total: 0, items: [] }))
      ]);

      setStatus(resStatus);
      if (resStatus?.theme === 'dark' || resStatus?.theme === 'light') {
        setTheme(resStatus.theme);
      }
      setDocuments(resDocs);
      setFolders(resFolders);
      setInboxItems(resInbox);
      setAuditLog(resAudit);
      setSystemDocuments(resSysDocs.items || []);
      setSystemDocumentsTotal(resSysDocs.total || 0);
    } catch (err) {
      console.error('Error cargando datos del sistema:', err);
    }
  };

  useEffect(() => {
    loadAllData();

    const sendHeartbeat = () => {
      fetch('/api/heartbeat').catch(() => { });
    };

    const heartbeatInterval = setInterval(sendHeartbeat, 15000);

    const handleWindowFocus = () => {
      sendHeartbeat();
      loadAllData();
    };
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };
    window.addEventListener('focus', handleWindowFocus);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      clearInterval(heartbeatInterval);
      window.removeEventListener('focus', handleWindowFocus);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  useEffect(() => {
    if (!status?.indexingStatus?.inProgress) return;
    const poll = setInterval(() => {
      loadAllData();
    }, 2500);
    return () => clearInterval(poll);
  }, [status?.indexingStatus?.inProgress]);

  const handleSearchQuery = async (query, folder = 'all', includeInbox = true, formatFilter = 'auto') => {
    setLoading(true);
    try {
      const res = await fetch('/api/agent/query', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query, folder, includeInbox, formatFilter })
      });
      if (!res.ok) {
        throw new Error(`El servidor respondió con estado ${res.status}`);
      }
      const data = await res.json();
      setAgentResponse(data);
      if (data?.tokenStats) {
        setStatus((prev) => prev
          ? {
              ...prev,
              aiStatus: {
                ...(prev.aiStatus || {}),
                tokenStats: data.tokenStats
              }
            }
          : prev);
      }
      return data;
    } catch (err) {
      const errData = {
        error: true,
        query,
        synthesis: `Ocurrió un problema al realizar la búsqueda (${err.message}).`,
        citations: [],
        totalFound: 0,
        usedGemini: false,
        engineUsed: 'local-only'
      };
      setAgentResponse(errData);
      return errData;
    } finally {
      setLoading(false);
    }
  };

  const handleCentralizedSearch = async (query, folder = 'all', includeInbox = true) => {
    const params = new URLSearchParams({
      q: query || '',
      folder: folder || 'all',
      includeInbox: String(includeInbox)
    });
    const res = await fetch(`/api/search?${params.toString()}`);
    return await res.json();
  };

  const handleCreateFolder = async (folderName) => {
    try {
      const res = await fetch('/api/folders/create', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderName })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Carpeta creada en la PC: ${data.folderName}`);
        await loadAllData();
        return { success: true, folderName: data.folderName };
      } else {
        showFeedback(`Error: ${data.error}`);
        return { success: false, error: data.error };
      }
    } catch (err) {
      showFeedback('Error al crear carpeta: ' + err.message);
      return { success: false, error: err.message };
    }
  };

  const handleRenameFolder = async (oldName, newName) => {
    try {
      const res = await fetch('/api/folders/rename', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldName, newName })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Carpeta renombrada de "${data.oldName}" a "${data.newName}"`);
        await loadAllData();
        return true;
      } else {
        showFeedback(`Error: ${data.error}`);
        return false;
      }
    } catch (err) {
      showFeedback('Error renombrando carpeta: ' + err.message);
      return false;
    }
  };

  const handleDeleteFolder = async (folderName, moveFilesToInbox = true) => {
    try {
      const res = await fetch('/api/folders/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderName, moveFilesToInbox })
      });
      const data = await res.json();
      if (data.success) {
        const extra = data.movedToInboxCount > 0
          ? ` (${data.movedToInboxCount} archivo(s) movidos a Bandeja de Entrada)`
          : '';
        showFeedback(`Carpeta "${data.folderName}" eliminada del agente${extra}.`);
        await loadAllData();
        return { success: true };
      } else {
        showFeedback(`Error: ${data.error}`);
        return { success: false, error: data.error };
      }
    } catch (err) {
      showFeedback('Error eliminando carpeta: ' + err.message);
      return { success: false, error: err.message };
    }
  };

  const handleUploadFolder = async (folderName, files) => {
    try {
      showFeedback(`Subiendo carpeta "${folderName}" (${files.length} archivos)...`);
      const res = await fetch('/api/folders/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ folderName, files })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Carpeta "${data.folderName}" subida con éxito (${data.savedCount} archivos guardados).`);
        loadAllData();
      } else {
        showFeedback(`Error: ${data.error}`);
      }
    } catch (err) {
      showFeedback('Error subiendo carpeta: ' + err.message);
    }
  };

  const handleUploadFiles = async (filesPayload, folderName) => {
    try {
      const filesArray = Array.isArray(filesPayload) ? filesPayload : [filesPayload];
      showFeedback(`Subiendo ${filesArray.length} documento(s)...`);
      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ files: filesArray, folderName })
      });
      const data = await res.json();
      if (data.success) {
        const destLabel = data.targetFolder ? `la carpeta "${data.targetFolder}"` : 'la Bandeja de Entrada (Inbox)';
        showFeedback(`${data.uploadedCount} documento(s) guardado(s) e indexados en ${destLabel}.`);
        await loadAllData();
        return true;
      } else {
        showFeedback(`Error: ${data.error}`);
        return false;
      }
    } catch (err) {
      showFeedback('Error subiendo archivos: ' + err.message);
      return false;
    }
  };

  const handleMoveDocument = async (documentId, filePath, targetFolder, targetName) => {
    try {
      const res = await fetch('/api/documents/move', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ documentId, filePath, targetFolder, targetName })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Documento organizado en la carpeta "${data.targetFolder}"`);
        await loadAllData();
        return true;
      } else {
        showFeedback(`Error al mover documento: ${data.error}`);
        return false;
      }
    } catch (err) {
      showFeedback('Error al mover documento: ' + err.message);
      return false;
    }
  };

  const handleMoveDocumentsBatch = async (docsToMove, targetFolder) => {
    if (!Array.isArray(docsToMove) || docsToMove.length === 0) return 0;
    let movedCount = 0;
    let lastError = '';

    for (const doc of docsToMove) {
      try {
        const res = await fetch('/api/documents/move', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            documentId: doc.id,
            filePath: doc.path,
            targetFolder,
            targetName: doc.originalName
          })
        });
        const data = await res.json();
        if (data.success) {
          movedCount++;
        } else {
          lastError = data.error || 'Error desconocido';
        }
      } catch (err) {
        lastError = err.message;
      }
    }

    if (movedCount > 0) {
      showFeedback(`${movedCount} archivo(s) agregado(s) a la carpeta "${targetFolder}".`);
      await loadAllData();
    } else if (lastError) {
      showFeedback(`Error al mover archivos: ${lastError}`);
    }
    return movedCount;
  };

  const handleOpenFile = async (filePath) => {
    try {
      const res = await fetch('/api/file/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Abriendo archivo en Windows: ${filePath}`);
      } else {
        showFeedback(`Aviso: ${data.error}`);
      }
    } catch (err) {
      showFeedback('Error al abrir archivo: ' + err.message);
    }
  };

  const handleRevealFolder = async (filePath) => {
    try {
      const res = await fetch('/api/file/reveal', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ filePath })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Abriendo carpeta en el Explorador de Windows`);
      } else {
        showFeedback(`Aviso: ${data.error}`);
      }
    } catch (err) {
      showFeedback('Error al abrir carpeta: ' + err.message);
    }
  };

  const handleAcceptInbox = async (id, targetFolder, targetName) => {
    try {
      const res = await fetch('/api/inbox/accept', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, targetFolder, targetName })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Archivo organizado en la carpeta "${data.targetFolder}"`);
        loadAllData();
      } else {
        showFeedback(`Error: ${data.error}`);
      }
    } catch (err) {
      showFeedback('Error organizando archivo: ' + err.message);
    }
  };

  const handleIgnoreInbox = async (id) => {
    try {
      const res = await fetch('/api/inbox/ignore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback('Elemento ignorado de la bandeja.');
        loadAllData();
      }
    } catch (err) {
      showFeedback('Error al ignorar: ' + err.message);
    }
  };

  const handleUndoOperation = async (operationId) => {
    try {
      const res = await fetch('/api/audit-log/undo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ operationId })
      });
      const data = await res.json();
      if (data.success) {
        showFeedback(`Operación revertida. Archivo restaurado en: ${data.restoredPath}`);
        loadAllData();
      } else {
        showFeedback(`Error al revertir: ${data.error}`);
      }
    } catch (err) {
      showFeedback('Error en reversión: ' + err.message);
    }
  };

  const handleExportBackup = async () => {
    try {
      showFeedback('Comprimiendo todos los archivos e historial en respaldo ZIP...');
      const res = await fetch('/api/backup', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        const b = data.backup || {};
        showFeedback(
          `Respaldo ZIP creado: ${b.fileName} (${b.archivedFilesCount ?? 0} archivo(s), ${b.historyCount ?? 0} movimiento(s)).`
        );
        await loadAllData();
      } else {
        showFeedback(`Error al generar respaldo: ${data.error || 'Error desconocido'}`);
      }
    } catch (err) {
      showFeedback('Error al generar respaldo: ' + err.message);
    }
  };

  const handleDownloadBackup = (fileName) => {
    const query = fileName ? `?file=${encodeURIComponent(fileName)}` : '';
    window.open(`/api/backup/download${query}`, '_blank');
  };

  const handleRestoreBackup = async (file) => {
    if (!file) return { success: false, error: 'Selecciona un archivo .zip válido.' };
    try {
      showFeedback(`Restaurando respaldo completo "${file.name}"...`);
      const base64 = await fileToBase64(file);
      const res = await fetch('/api/backup/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fileName: file.name, base64 })
      });
      const data = await res.json();
      if (data.success) {
        if (data.restoredTheme === 'dark' || data.restoredTheme === 'light') {
          setTheme(data.restoredTheme);
        }
        showFeedback(
          `Respaldo migrado con éxito: ${data.restoredFilesCount || 0} archivo(s) y ${data.restoredFoldersCount || 0} carpeta(s) restaurados (SHA-256 verificado).`
        );
        await loadAllData();
        return data;
      } else {
        showFeedback(`Error al restaurar respaldo: ${data.error || 'Archivo inválido'}`);
        return data;
      }
    } catch (err) {
      showFeedback('Error restaurando respaldo: ' + err.message);
      return { success: false, error: err.message };
    }
  };

  const handleChangeTheme = async (nextTheme) => {
    const normalized = nextTheme === 'dark' ? 'dark' : 'light';
    setTheme(normalized);
    try {
      await fetch('/api/settings/ui', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ theme: normalized })
      });
      showFeedback(normalized === 'dark' ? 'Modo oscuro activado.' : 'Modo claro activado.');
    } catch {
      // El tema ya quedó aplicado localmente
    }
  };

  const handleExportCsv = () => {
    window.open('/api/export/csv', '_blank');
  };

  const handleReindex = async () => {
    try {
      const res = await fetch('/api/index/reindex', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        showFeedback(data.indexingInProgress
          ? 'Actualizando índice del PC en segundo plano...'
          : 'Motor de búsqueda centralizado reindexado.');
        await loadAllData();
      }
    } catch (err) {
      showFeedback('Error al reindexar: ' + err.message);
    }
  };

  const handleUpdateSystemFolders = async (payload) => {
    try {
      const res = await fetch('/api/settings/folders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        if (data.indexingInProgress) {
          showFeedback('Escaneando carpetas de tu PC en segundo plano...');
        } else {
          showFeedback(`Índice del sistema actualizado (${data.systemCount} archivos de PC indexados).`);
        }
        await loadAllData();
      } else {
        showFeedback(`Error: ${data.error}`);
      }
    } catch (err) {
      showFeedback('Error actualizando carpetas del sistema: ' + err.message);
    }
  };

  const handleUpdateAiSettings = async (payload) => {
    try {
      const res = await fetch('/api/settings/ai', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (data.success) {
        showFeedback('Configuración de IA híbrida guardada correctamente.');
        await loadAllData();
        return { success: true };
      } else {
        showFeedback(`Error: ${data.error}`);
        return { success: false, error: data.error };
      }
    } catch (err) {
      showFeedback('Error guardando configuración de IA: ' + err.message);
      return { success: false, error: err.message };
    }
  };

  const handlePrepareLocalAi = async () => {
    try {
      showFeedback('Preparando modelo semántico local (puede tardar en la primera descarga)...');
      const res = await fetch('/api/ai/local-model/prepare', { method: 'POST' });
      const data = await res.json();
      if (data.success) {
        showFeedback(`IA Local lista (${data.totalVectorDocs || 0} documento(s) vectorizados en tu PC).`);
        await loadAllData();
        return { success: true };
      } else {
        showFeedback(`Error activando IA Local: ${data.error}`);
        return { success: false, error: data.error };
      }
    } catch (err) {
      showFeedback('Error activando IA Local: ' + err.message);
      return { success: false, error: err.message };
    }
  };

  const handleTestGemini = async (apiKey) => {
    try {
      const res = await fetch('/api/ai/test-gemini', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey })
      });
      return await res.json();
    } catch (err) {
      return { ok: false, error: err.message };
    }
  };

  return (
    <div className="app-container">
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        inboxCount={inboxItems.length}
      />

      <main className="main-content">
        {activeTab === 'home' && (
          <HomeView
            folders={folders}
            totalDocsCount={status?.totalIndexedCount ?? (documents.length + inboxItems.length)}
            indexingStatus={status?.indexingStatus}
            scanSystemFolders={status ? Boolean(status.scanSystemFolders) : true}
            aiTokenStats={status?.aiStatus?.tokenStats}
            onEnablePcScan={() => handleUpdateSystemFolders({ scanSystemFolders: true })}
            onSearchQuery={handleSearchQuery}
            agentResponse={agentResponse}
            loading={loading}
            onOpenFile={handleOpenFile}
            onRevealFolder={handleRevealFolder}
            onMoveDocument={handleMoveDocument}
            onGoToExplorer={() => setActiveTab('explorer')}
            feedbackMsg={feedbackMsg}
          />
        )}

        {activeTab === 'explorer' && (
          <ExplorerView
            documents={documents}
            inboxItems={inboxItems}
            systemDocuments={systemDocuments}
            systemDocumentsTotal={systemDocumentsTotal}
            folders={folders}
            onCreateFolder={handleCreateFolder}
            onRenameFolder={handleRenameFolder}
            onUploadFolder={handleUploadFolder}
            onUploadFiles={handleUploadFiles}
            onMoveDocument={handleMoveDocument}
            onMoveDocumentsBatch={handleMoveDocumentsBatch}
            onCentralizedSearch={handleCentralizedSearch}
            onOpenFile={handleOpenFile}
            onRevealFolder={handleRevealFolder}
            feedbackMsg={feedbackMsg}
          />
        )}

        {activeTab === 'inbox' && (
          <InboxView
            inboxItems={inboxItems}
            folders={folders}
            onAcceptInbox={handleAcceptInbox}
            onIgnoreInbox={handleIgnoreInbox}
            onOpenFile={handleOpenFile}
            onUploadFiles={handleUploadFiles}
            feedbackMsg={feedbackMsg}
          />
        )}

        {activeTab === 'settings' && (
          <SettingsView
            status={status}
            folders={folders}
            theme={theme}
            onChangeTheme={handleChangeTheme}
            auditLog={auditLog}
            onUndoOperation={handleUndoOperation}
            onExportBackup={handleExportBackup}
            onDownloadBackup={handleDownloadBackup}
            onRestoreBackup={handleRestoreBackup}
            onRevealFolder={handleRevealFolder}
            onExportCsv={handleExportCsv}
            onReindex={handleReindex}
            onUpdateSystemFolders={handleUpdateSystemFolders}
            onUpdateAiSettings={handleUpdateAiSettings}
            onPrepareLocalAi={handlePrepareLocalAi}
            onTestGemini={handleTestGemini}
            onUploadFolder={handleUploadFolder}
            onUploadFiles={handleUploadFiles}
            onCreateFolder={handleCreateFolder}
            onRenameFolder={handleRenameFolder}
            onDeleteFolder={handleDeleteFolder}
            onGoToExplorer={() => setActiveTab('explorer')}
            feedbackMsg={feedbackMsg}
          />
        )}
      </main>
    </div>
  );
}
