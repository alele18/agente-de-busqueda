import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { writeZipArchive, readZipArchive } from './zip-utils.js';

export class StorageManager {
  constructor(customDataDir = null) {
    if (customDataDir) {
      this.dataDir = customDataDir;
    } else if (process.env.APP_DATA_DIR) {
      this.dataDir = process.env.APP_DATA_DIR;
    } else {
      const appData = process.env.APPDATA || (
        process.platform === 'darwin'
          ? path.join(os.homedir(), 'Library', 'Application Support')
          : path.join(os.homedir(), '.local', 'share')
      );

      let target = appData ? path.join(appData, 'GestorDocumentalIA', 'data') : null;
      let isWritable = false;
      if (target) {
        try {
          fs.mkdirSync(target, { recursive: true });
          fs.accessSync(target, fs.constants.W_OK);
          isWritable = true;
          this.dataDir = target;
        } catch {
          isWritable = false;
        }
      }

      if (!isWritable) {
        const homeTarget = path.join(os.homedir(), '.gestor_documental_data');
        try {
          fs.mkdirSync(homeTarget, { recursive: true });
          this.dataDir = homeTarget;
        } catch {
          this.dataDir = path.resolve('.data');
        }
      }
    }

    this.ensureDirectories();
    this.initDefaultData();
  }

  ensureDirectories() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
    const backupsDir = path.join(this.dataDir, 'backups');
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }
  }

  getDataDirPath() {
    return this.dataDir;
  }

  getFilePath(filename) {
    return path.join(this.dataDir, filename);
  }

  readJson(filename, defaultValue = []) {
    const fullPath = this.getFilePath(filename);
    try {
      if (!fs.existsSync(fullPath)) {
        this.writeJson(filename, defaultValue);
        return defaultValue;
      }
      const raw = fs.readFileSync(fullPath, 'utf-8');
      return JSON.parse(raw);
    } catch (err) {
      console.error(`Error reading ${filename}:`, err.message);
      return defaultValue;
    }
  }

  writeJson(filename, data) {
    const fullPath = this.getFilePath(filename);
    fs.writeFileSync(fullPath, JSON.stringify(data, null, 2), 'utf-8');
  }

  writeJsonCompact(filename, data) {
    const fullPath = this.getFilePath(filename);
    fs.writeFileSync(fullPath, JSON.stringify(data), 'utf-8');
  }

  initDefaultData() {
    // Audit log
    const auditPath = this.getFilePath('audit_log.json');
    if (!fs.existsSync(auditPath)) {
      this.writeJson('audit_log.json', []);
    }

    // Inbox
    const inboxPath = this.getFilePath('inbox.json');
    if (!fs.existsSync(inboxPath)) {
      this.writeJson('inbox.json', []);
    }

    // Documents
    const docsPath = this.getFilePath('documents.json');
    if (!fs.existsSync(docsPath)) {
      this.writeJson('documents.json', []);
    }

    // Settings
    const settingsPath = this.getFilePath('settings.json');
    if (!fs.existsSync(settingsPath)) {
      const defaultSettings = {
        dataDir: this.dataDir,
        monitoredFolders: [],
        aiMode: 'local-first',
        lastBackup: null
      };
      this.writeJson('settings.json', defaultSettings);
    }
  }

  // Backup Export (ZIP completo y fiel de todo el sistema para respaldo y migración entre laptops)
  exportBackup(options = {}) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFileName = `backup_gestor_${timestamp}.zip`;
    const backupFilePath = path.join(this.dataDir, 'backups', backupFileName);

    const documents = this.readJson('documents.json', []);
    const inbox = this.readJson('inbox.json', []);
    const auditLog = this.readJson('audit_log.json', []);
    const settings = this.readJson('settings.json', {});
    const summaryCache = fs.existsSync(this.getFilePath('summary_cache.json'))
      ? this.readJson('summary_cache.json', {})
      : null;
    const tokenStats = fs.existsSync(this.getFilePath('token_stats.json'))
      ? this.readJson('token_stats.json', null)
      : null;
    const semanticVectors = fs.existsSync(this.getFilePath('semantic_vectors.json'))
      ? this.readJson('semantic_vectors.json', null)
      : null;
    const geminiVectors = fs.existsSync(this.getFilePath('gemini_vectors.json'))
      ? this.readJson('gemini_vectors.json', null)
      : null;

    const entries = [];
    const usedNames = new Set();
    const seenDiskPaths = new Set();
    const missingFiles = [];
    const fileChecksums = {};
    const workspaceFoldersSet = new Set();
    let archivedFilesCount = 0;

    const sanitizeArchiveSegment = (seg = '') =>
      String(seg).replace(/[<>:"|?*\x00-\x1f]/g, '_').replace(/^\.+$/, '_') || 'archivo';

    const makeUniqueEntryName = (desiredPath) => {
      const normalized = desiredPath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (!usedNames.has(normalized.toLowerCase())) {
        usedNames.add(normalized.toLowerCase());
        return normalized;
      }
      const ext = path.posix.extname(normalized);
      const dir = path.posix.dirname(normalized);
      const base = path.posix.basename(normalized, ext);
      let idx = 2;
      while (true) {
        const candidate = dir === '.' ? `${base}_${idx}${ext}` : `${dir}/${base}_${idx}${ext}`;
        if (!usedNames.has(candidate.toLowerCase())) {
          usedNames.add(candidate.toLowerCase());
          return candidate;
        }
        idx++;
      }
    };

    const addDiskFile = (filePath, folderSubpath) => {
      if (!filePath) return;
      const resolved = path.resolve(filePath);
      const diskKey = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
      if (seenDiskPaths.has(diskKey)) return;

      if (!fs.existsSync(resolved)) {
        missingFiles.push(resolved);
        return;
      }

      try {
        const stat = fs.statSync(resolved);
        if (!stat.isFile()) return;
        // Límite de seguridad por archivo individual (100 MB) para evitar desbordar memoria al comprimir
        if (stat.size > 100 * 1024 * 1024) {
          missingFiles.push(`${resolved} (omitido > 100 MB)`);
          return;
        }
        const rawData = fs.readFileSync(resolved);
        const safeSub = folderSubpath.split(/[/\\]+/).filter(Boolean).map(sanitizeArchiveSegment).join('/');
        const fileName = sanitizeArchiveSegment(path.basename(resolved));
        const zipEntryName = makeUniqueEntryName(safeSub ? `${safeSub}/${fileName}` : fileName);
        const sha256 = crypto.createHash('sha256').update(rawData).digest('hex');
        entries.push({ name: zipEntryName, data: rawData, mtime: stat.mtime });
        fileChecksums[zipEntryName] = { sha256, size: rawData.length };
        seenDiskPaths.add(diskKey);
        archivedFilesCount++;
      } catch {
        missingFiles.push(resolved);
      }
    };

    // 1. Recorrer primero el workspace real para preservar estructura fiel de carpetas (incluyendo subcarpetas y carpetas vacías)
    const rootProjectFiles = new Set([
      'package.json', 'package-lock.json', 'vite.config.js', 'index.html',
      'iniciar_gestor_documental.bat', 'readme.md', 'diagrama_de_procesos.md'
    ]);
    const ignoredOsFiles = new Set(['.ds_store', 'thumbs.db', 'desktop.ini']);

    if (options.workspaceDir && fs.existsSync(options.workspaceDir)) {
      const ignoredDirs = new Set(['node_modules', 'dist', 'src', 'server', 'test', '.git', '.data', 'release', 'installer', 'scripts']);
      const walkWorkspace = (dirPath, relFolder) => {
        try {
          const items = fs.readdirSync(dirPath, { withFileTypes: true });
          for (const entry of items) {
            if (entry.name.startsWith('.')) continue;
            const full = path.join(dirPath, entry.name);
            if (entry.isDirectory()) {
              if (!relFolder && ignoredDirs.has(entry.name.toLowerCase())) continue;
              const nextRel = relFolder ? `${relFolder}/${entry.name}` : entry.name;
              const safeRel = nextRel.split(/[/\\]+/).filter(Boolean).map(sanitizeArchiveSegment).join('/');
              if (safeRel && !safeRel.toLowerCase().startsWith('inbox')) {
                workspaceFoldersSet.add(safeRel);
              }
              walkWorkspace(full, nextRel);
            } else if (entry.isFile()) {
              const lowerName = entry.name.toLowerCase();
              if (ignoredOsFiles.has(lowerName)) continue;
              if (!relFolder) {
                if (rootProjectFiles.has(lowerName)) continue;
                addDiskFile(full, 'archivos/Inbox');
              } else {
                const targetSub = relFolder.toLowerCase().startsWith('inbox')
                  ? 'archivos/Inbox'
                  : `archivos/Carpetas/${relFolder}`;
                addDiskFile(full, targetSub);
              }
            }
          }
        } catch {
          // Ignorar directorios inaccesibles
        }
      };
      walkWorkspace(options.workspaceDir, '');
    }

    // 2. Asegurar también cualquier documento o item de inbox referenciado en JSON (aunque estuviera fuera del workspace)
    for (const doc of documents) {
      const subParts = [doc.folder || 'General', doc.subfolder || ''].filter(Boolean).join('/');
      if (doc.folder) {
        workspaceFoldersSet.add(doc.folder.split(/[/\\]+/).filter(Boolean).map(sanitizeArchiveSegment).join('/'));
      }
      addDiskFile(doc.path, `archivos/Carpetas/${subParts}`);
    }

    for (const item of inbox) {
      addDiskFile(item.path, 'archivos/Inbox');
    }

    const historyHeaders = ['ID', 'Fecha', 'Tipo', 'Documento ID', 'Ruta Origen', 'Ruta Destino', 'Motivo', 'Deshecho', 'Fecha Reversión'];
    const historyRows = auditLog.map((e) => [
      `"${e.id || ''}"`,
      `"${e.timestamp || ''}"`,
      `"${e.type || ''}"`,
      `"${e.documentId || ''}"`,
      `"${(e.sourcePath || '').replace(/"/g, '""')}"`,
      `"${(e.targetPath || '').replace(/"/g, '""')}"`,
      `"${(e.reason || '').replace(/"/g, '""')}"`,
      `"${e.undone ? 'Sí' : 'No'}"`,
      `"${e.undoneAt || ''}"`
    ]);
    const historyCsv = [historyHeaders.join(','), ...historyRows.map((r) => r.join(','))].join('\n');

    const includedStateFiles = ['manifest.json', 'documents.json', 'inbox.json', 'audit_log.json', 'settings.json', 'documentos.csv', 'historial_movimientos.csv'];
    const optionalStates = [
      ['summary_cache.json', summaryCache],
      ['token_stats.json', tokenStats],
      ['semantic_vectors.json', semanticVectors],
      ['gemini_vectors.json', geminiVectors]
    ];
    for (const [name, data] of optionalStates) {
      if (data !== null) {
        includedStateFiles.push(name);
      }
    }

    const workspaceFolders = Array.from(workspaceFoldersSet).sort();

    const manifest = {
      version: '2.0.0',
      format: 'zip',
      backupType: 'full-system',
      exportedAt: new Date().toISOString(),
      sourcePlatform: process.platform,
      documentCount: documents.length,
      inboxCount: inbox.length,
      historyCount: auditLog.length,
      foldersCount: workspaceFolders.length,
      workspaceFolders,
      archivedFilesCount,
      missingFilesCount: missingFiles.length,
      missingFiles,
      includedStateFiles,
      fileChecksums
    };

    entries.push(
      { name: 'datos/manifest.json', data: Buffer.from(JSON.stringify(manifest, null, 2), 'utf8') },
      { name: 'datos/documents.json', data: Buffer.from(JSON.stringify(documents, null, 2), 'utf8') },
      { name: 'datos/inbox.json', data: Buffer.from(JSON.stringify(inbox, null, 2), 'utf8') },
      { name: 'datos/audit_log.json', data: Buffer.from(JSON.stringify(auditLog, null, 2), 'utf8') },
      { name: 'datos/settings.json', data: Buffer.from(JSON.stringify(settings, null, 2), 'utf8') },
      { name: 'datos/documentos.csv', data: Buffer.from(this.exportCsv(), 'utf8') },
      { name: 'datos/historial_movimientos.csv', data: Buffer.from(historyCsv, 'utf8') }
    );

    for (const [name, data] of optionalStates) {
      if (data !== null) {
        entries.push({
          name: `datos/${name}`,
          data: Buffer.from(JSON.stringify(data, null, 2), 'utf8')
        });
      }
    }

    writeZipArchive(backupFilePath, entries);
    const zipStat = fs.statSync(backupFilePath);

    const updatedSettings = this.readJson('settings.json', {});
    updatedSettings.lastBackup = {
      fileName: backupFileName,
      path: backupFilePath,
      date: manifest.exportedAt,
      documentCount: documents.length,
      inboxCount: inbox.length,
      foldersCount: workspaceFolders.length,
      archivedFilesCount,
      historyCount: auditLog.length,
      zipSizeBytes: zipStat.size,
      format: 'zip',
      backupType: 'full-system'
    };
    this.writeJson('settings.json', updatedSettings);

    return updatedSettings.lastBackup;
  }

  /**
   * Restaura / migra un respaldo completo (.zip) en esta laptop:
   * - Verifica integridad CRC-32 y SHA-256 (cuando existe manifest v2).
   * - Recrea carpetas (incluidas las vacías), archivos organizados e Inbox en workspaceDir.
   * - Restaura configuración, historial de auditoría, resúmenes y vectores adaptados a esta PC.
   */
  restoreBackup(zipInput, options = {}) {
    const workspaceDir = options.workspaceDir ? path.resolve(options.workspaceDir) : null;
    if (!workspaceDir) {
      throw new Error('Se requiere workspaceDir para restaurar el respaldo.');
    }
    if (!fs.existsSync(workspaceDir)) {
      fs.mkdirSync(workspaceDir, { recursive: true });
    }

    const entries = readZipArchive(zipInput);
    const entryMap = new Map();
    for (const e of entries) {
      const normalized = e.name.replace(/\\/g, '/').replace(/^\/+/, '');
      entryMap.set(normalized, e);
    }

    const manifestEntry = entryMap.get('datos/manifest.json');
    if (!manifestEntry) {
      throw new Error('Este archivo .zip no es un respaldo válido del Gestor Documental IA (falta datos/manifest.json).');
    }

    let manifest;
    try {
      manifest = JSON.parse(manifestEntry.data.toString('utf8'));
    } catch {
      throw new Error('El manifiesto del respaldo (datos/manifest.json) está dañado.');
    }

    const expectedChecksums = manifest.fileChecksums || {};
    const safeSegments = (relPath) => {
      const segs = String(relPath || '')
        .replace(/\\/g, '/')
        .split('/')
        .map((s) => s.trim())
        .filter((s) => s && s !== '.' && s !== '..');
      return segs.map((s) => s.replace(/[<>:"|?*\x00-\x1f]/g, '_'));
    };

    const ensureInsideDir = (baseDir, targetPath) => {
      const resBase = path.resolve(baseDir);
      const resTarget = path.resolve(targetPath);
      const baseCmp = process.platform === 'win32' ? resBase.toLowerCase() : resBase;
      const targetCmp = process.platform === 'win32' ? resTarget.toLowerCase() : resTarget;
      if (targetCmp !== baseCmp && !targetCmp.startsWith(baseCmp + path.sep)) {
        throw new Error(`Ruta insegura bloqueada durante restauración: ${targetPath}`);
      }
      return resTarget;
    };

    let restoredFoldersCount = 0;
    let restoredFilesCount = 0;
    let verifiedChecksumsCount = 0;
    const checksumMismatches = [];

    // 1. Recrear carpetas declaradas en el manifiesto (incluyendo carpetas vacías)
    const declaredFolders = Array.isArray(manifest.workspaceFolders) ? manifest.workspaceFolders : [];
    for (const relFolder of declaredFolders) {
      const segs = safeSegments(relFolder);
      if (segs.length === 0) continue;
      const targetDir = ensureInsideDir(workspaceDir, path.join(workspaceDir, ...segs));
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }
      restoredFoldersCount++;
    }

    // 2. Restaurar todos los archivos en archivos/Carpetas/... y archivos/Inbox/...
    for (const [normName, entry] of entryMap.entries()) {
      if (entry.isDirectory) continue;

      let destPath = null;
      if (normName.startsWith('archivos/Carpetas/')) {
        const rel = normName.slice('archivos/Carpetas/'.length);
        const segs = safeSegments(rel);
        if (segs.length === 0) continue;
        destPath = ensureInsideDir(workspaceDir, path.join(workspaceDir, ...segs));
      } else if (normName.startsWith('archivos/Inbox/')) {
        const rel = normName.slice('archivos/Inbox/'.length);
        const segs = safeSegments(rel);
        if (segs.length === 0) continue;
        // En el agente, los archivos pendientes en Inbox viven en la raíz de workspaceDir
        destPath = ensureInsideDir(workspaceDir, path.join(workspaceDir, segs[segs.length - 1]));
      } else {
        continue;
      }

      const expected = expectedChecksums[normName];
      if (expected?.sha256) {
        const actualSha = crypto.createHash('sha256').update(entry.data).digest('hex');
        if (actualSha !== expected.sha256) {
          checksumMismatches.push(normName);
          continue;
        }
        verifiedChecksumsCount++;
      }

      const parentDir = path.dirname(destPath);
      if (!fs.existsSync(parentDir)) {
        fs.mkdirSync(parentDir, { recursive: true });
      }
      fs.writeFileSync(destPath, entry.data);
      restoredFilesCount++;
    }

    // 3. Restaurar estado persistente en dataDir (adaptado a la nueva laptop)
    const restoredStateFiles = [];
    const stateJsonFiles = [
      'audit_log.json',
      'summary_cache.json',
      'token_stats.json',
      'semantic_vectors.json',
      'gemini_vectors.json'
    ];

    for (const fileName of stateJsonFiles) {
      const stateEntry = entryMap.get(`datos/${fileName}`);
      if (!stateEntry) continue;
      try {
        const parsed = JSON.parse(stateEntry.data.toString('utf8'));
        this.writeJson(fileName, parsed);
        restoredStateFiles.push(fileName);
      } catch {
        // Ignorar JSON malformado en archivo auxiliar
      }
    }

    let restoredTheme = null;
    const settingsEntry = entryMap.get('datos/settings.json');
    if (settingsEntry) {
      try {
        const incoming = JSON.parse(settingsEntry.data.toString('utf8'));
        const current = this.readJson('settings.json', {});
        const mergedSettings = {
          ...current,
          ...incoming,
          dataDir: this.dataDir,
          // Filtrar monitoredFolders a rutas que existan en esta laptop
          monitoredFolders: Array.isArray(incoming.monitoredFolders)
            ? incoming.monitoredFolders.filter((p) => {
                try { return fs.existsSync(p) && fs.statSync(p).isDirectory(); } catch { return false; }
              })
            : (current.monitoredFolders || [])
        };
        this.writeJson('settings.json', mergedSettings);
        restoredStateFiles.push('settings.json');
        if (mergedSettings.theme === 'dark' || mergedSettings.theme === 'light') {
          restoredTheme = mergedSettings.theme;
        }
      } catch {
        // Ignorar settings malformados
      }
    }

    return {
      success: true,
      backupVersion: manifest.version || '1.0.0',
      exportedAt: manifest.exportedAt || null,
      restoredFoldersCount,
      restoredFilesCount,
      verifiedChecksumsCount,
      checksumMismatches,
      restoredStateFiles,
      restoredTheme
    };
  }

  // Export CSV
  exportCsv() {
    const docs = this.readJson('documents.json');
    const headers = [
      'ID',
      'Nombre Original',
      'Nombre Normalizado',
      'Carpeta en PC',
      'Ruta Física',
      'Tamaño (KB)',
      'Fecha Modificación',
      'Hash SHA256'
    ];

    const rows = docs.map(d => [
      `"${d.id || ''}"`,
      `"${(d.originalName || '').replace(/"/g, '""')}"`,
      `"${(d.normalizedName || '').replace(/"/g, '""')}"`,
      `"${(d.folder || 'Sin carpeta').replace(/"/g, '""')}"`,
      `"${(d.path || '').replace(/"/g, '""')}"`,
      ((d.size || 0) / 1024).toFixed(1),
      `"${d.modifiedAt || ''}"`,
      `"${d.hash || ''}"`
    ]);

    const csvContent = [headers.join(','), ...rows.map(r => r.join(','))].join('\n');
    return csvContent;
  }
}
