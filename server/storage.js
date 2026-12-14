import fs from 'fs';
import path from 'path';
import os from 'os';
import { writeZipArchive } from './zip-utils.js';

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

  // Backup Export (ZIP comprimido con todos los archivos y el historial completo)
  exportBackup(options = {}) {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backupFileName = `backup_gestor_${timestamp}.zip`;
    const backupFilePath = path.join(this.dataDir, 'backups', backupFileName);

    const documents = this.readJson('documents.json', []);
    const inbox = this.readJson('inbox.json', []);
    const auditLog = this.readJson('audit_log.json', []);
    const settings = this.readJson('settings.json', {});

    const entries = [];
    const usedNames = new Set();
    const seenDiskPaths = new Set();
    const missingFiles = [];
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
        // Limite de seguridad por archivo individual (100 MB) para evitar desbordar memoria al comprimir
        if (stat.size > 100 * 1024 * 1024) {
          missingFiles.push(`${resolved} (omitido > 100 MB)`);
          return;
        }
        const rawData = fs.readFileSync(resolved);
        const safeSub = folderSubpath.split(/[/\\]+/).filter(Boolean).map(sanitizeArchiveSegment).join('/');
        const fileName = sanitizeArchiveSegment(path.basename(resolved));
        const zipEntryName = makeUniqueEntryName(safeSub ? `${safeSub}/${fileName}` : fileName);
        entries.push({ name: zipEntryName, data: rawData, mtime: stat.mtime });
        seenDiskPaths.add(diskKey);
        archivedFilesCount++;
      } catch {
        missingFiles.push(resolved);
      }
    };

    for (const doc of documents) {
      const folderPart = doc.folder ? `archivos/Carpetas/${doc.folder}` : 'archivos/Carpetas/General';
      addDiskFile(doc.path, folderPart);
    }

    for (const item of inbox) {
      addDiskFile(item.path, 'archivos/Inbox');
    }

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
              walkWorkspace(full, relFolder ? `${relFolder}/${entry.name}` : entry.name);
            } else if (entry.isFile() && relFolder) {
              const targetSub = relFolder.toLowerCase().startsWith('inbox')
                ? 'archivos/Inbox'
                : `archivos/Carpetas/${relFolder}`;
              addDiskFile(full, targetSub);
            }
          }
        } catch {
          // Ignorar directorios inaccesibles
        }
      };
      walkWorkspace(options.workspaceDir, '');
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

    const manifest = {
      version: '1.0.0',
      format: 'zip',
      exportedAt: new Date().toISOString(),
      documentCount: documents.length,
      inboxCount: inbox.length,
      historyCount: auditLog.length,
      archivedFilesCount,
      missingFilesCount: missingFiles.length,
      missingFiles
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

    writeZipArchive(backupFilePath, entries);
    const zipStat = fs.statSync(backupFilePath);

    const updatedSettings = this.readJson('settings.json', {});
    updatedSettings.lastBackup = {
      fileName: backupFileName,
      path: backupFilePath,
      date: manifest.exportedAt,
      documentCount: documents.length,
      inboxCount: inbox.length,
      archivedFilesCount,
      historyCount: auditLog.length,
      zipSizeBytes: zipStat.size,
      format: 'zip'
    };
    this.writeJson('settings.json', updatedSettings);

    return updatedSettings.lastBackup;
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
