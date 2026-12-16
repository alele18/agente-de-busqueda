import http from 'http';
import fs from 'fs';
import path from 'path';
import os from 'os';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { exec, spawn } from 'child_process';
import { StorageManager } from './storage.js';
import { DocumentExtractor } from './extractor.js';
import { HybridSearchEngine } from './search-engine.js';
import { AiAgentAssistant } from './ai-agent.js';
import { SafeFileSystem } from './safe-fs.js';
import { LocalSemanticEngine } from './semantic-local.js';
import { GeminiSearchClient } from './gemini-client.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

function computeServerBuildSignature() {
  try {
    const files = ['desktop-main.js', 'ai-agent.js', 'extractor.js', 'gemini-client.js', 'search-engine.js'];
    return files.map((f) => {
      const p = path.join(__dirname, f);
      return fs.existsSync(p) ? `${f}:${Math.floor(fs.statSync(p).mtimeMs)}` : f;
    }).join('|');
  } catch {
    return 'v1';
  }
}
const SERVER_BUILD_SIGNATURE = computeServerBuildSignature();

const SYSTEM_DIRS = new Set(['node_modules', 'dist', 'src', 'server', 'test', '.git', '.data', 'release', 'installer', 'scripts']);
const ROOT_PROJECT_FILES = new Set([
  'package.json',
  'package-lock.json',
  'vite.config.js',
  'index.html',
  'Iniciar_Gestor_Documental.bat',
  'README.md',
  'DIAGRAMA_DE_PROCESOS.md'
]);
const IGNORED_OS_FILES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', 'ntuser.dat', 'hiberfil.sys', 'pagefile.sys', 'swapfile.sys']);
const SKIP_SYSTEM_DIRS = new Set([
  'node_modules', 'appdata', '$recycle.bin', '$windows.~bt', '$windows.~ws',
  'system volume information', 'windows', 'program files', 'program files (x86)',
  'programdata', 'recovery', 'perflogs', 'msocache', 'intel', 'amd', 'nvidia',
  'drivers', 'boot', 'efi', 'users', 'default', 'all users', 'public',
  '__pycache__', 'venv', '.venv', 'anaconda3', 'miniconda3', 'dist', 'build',
  'target', 'bin', 'obj', '.git', '.svn', '.hg', 'temp', 'tmp', 'cache',
  'application data', 'local settings', 'cookies', 'recent', 'sendto', 'nethood', 'printhood',
  '3d objects', 'contacts', 'favorites', 'links', 'saved games', 'searches', 'tracing',
  'intelgraphicsprofiles', 'microsoftedgebackups', 'onedrivetemp',
  'java', 'jdk', 'jre', 'plugins', 'features', 'windowsapps', 'npm-cache',
  'site-packages', '.m2', '.gradle', '.cargo', '.rustup', 'chocolatey', 'scoop'
]);
const SKIP_DIR_REGEX = /^(jdk|jre|sts-[\d.]|eclipse|android-sdk|python\d)/i;
const IGNORED_BINARY_EXTENSIONS = new Set([
  '.exe', '.dll', '.sys', '.drv', '.ocx', '.cpl', '.scr', '.msi', '.msp', '.cab',
  '.tmp', '.temp', '.bak', '.lnk', '.url', '.ico', '.cur', '.ttf', '.otf', '.woff',
  '.woff2', '.eot', '.so', '.dylib', '.o', '.obj', '.lib', '.a', '.pdb', '.pyc',
  '.pyo', '.class', '.wasm', '.pak', '.asar', '.lock', '.mui', '.cat', '.etl',
  '.evtx', '.blf', '.regtrans-ms', '.bin', '.dat'
]);
const MAX_SYSTEM_FILE_SIZE = 15 * 1024 * 1024;
const DOCUMENT_EXTENSIONS = new Set([
  '.doc', '.docx', '.pdf', '.txt', '.md', '.markdown', '.rtf',
  '.odt', '.ods', '.odp', '.xls', '.xlsx', '.ppt', '.pptx',
  '.csv', '.tsv', '.json', '.xml', '.html', '.htm', '.epub',
  '.tex', '.log', '.yaml', '.yml', '.eml', '.msg', '.pages',
  '.numbers', '.key', '.wps', '.xps', '.svg', '.drawio', '.vsdx',
  '.puml', '.mmd', '.ini', '.conf', '.sql', '.py', '.js', '.ts',
  '.jsx', '.tsx', '.java', '.c', '.cpp', '.cs', '.php', '.rb',
  '.sh', '.bat', '.ps1', '.png', '.jpg', '.jpeg', '.webp', '.bmp', '.tiff', '.gif'
]);

export class DesktopAppCore {
  constructor(customPort = 47891, customDataDir = null, customWorkspaceDir = null) {
    this.port = customPort;
    this.isTestMode = Boolean(customDataDir);
    this.workspaceDir = customWorkspaceDir
      ? path.resolve(customWorkspaceDir)
      : (process.env.APP_WORKSPACE_DIR ? path.resolve(process.env.APP_WORKSPACE_DIR) : rootDir);
    if (!fs.existsSync(this.workspaceDir)) {
      fs.mkdirSync(this.workspaceDir, { recursive: true });
    }
    this.storage = new StorageManager(customDataDir);
    this.safeFs = new SafeFileSystem(this.storage);
    this.searchEngine = new HybridSearchEngine();
    this.localSemanticEngine = new LocalSemanticEngine(this.storage);
    this.geminiClient = new GeminiSearchClient();
    this.activeWindowProcess = null;
    this.lastHeartbeat = Date.now();
    this.hasSeenHeartbeat = false;
    this.indexingStatus = {
      inProgress: false,
      scannedFiles: 0,
      currentFolder: '',
      lastCompletedAt: null
    };
    this._scanToken = 0;
    this._centralizedDocsCache = null;
    this._centralizedById = new Map();
    this._centralizedByPath = new Map();

    this.initSystem();
  }

  getAiConfig() {
    const settings = this.storage.readJson('settings.json', {});
    const rawKey = (settings.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();
    return {
      // IA Local siempre activa: no se permite desactivarla
      localSemanticEnabled: true,
      geminiFallbackEnabled: settings.geminiFallbackEnabled !== undefined ? Boolean(settings.geminiFallbackEnabled) : true,
      geminiApiKey: rawKey,
      geminiModel: (settings.geminiModel || 'gemini-4-hydrogen').trim()
    };
  }

  getTokenStats() {
    const today = new Date().toISOString().slice(0, 10);
    const raw = this.storage.readJson('token_stats.json', {
      todayDate: today,
      todayTokens: 0,
      todayInputTokens: 0,
      todayOutputTokens: 0,
      todayRequests: 0,
      allTimeTokens: 0,
      allTimeRequests: 0,
      lastRequest: null
    });

    if (raw.todayDate !== today) {
      raw.todayDate = today;
      raw.todayTokens = 0;
      raw.todayInputTokens = 0;
      raw.todayOutputTokens = 0;
      raw.todayRequests = 0;
      this.storage.writeJson('token_stats.json', raw);
    }

    return {
      ...raw,
      contextWindowTokens: 1048576
    };
  }

  recordGeminiTokenUsage(tokenUsage = {}, model = '') {
    const stats = this.getTokenStats();
    const input = Number(tokenUsage.inputTokens || 0) || 0;
    const output = Number(tokenUsage.outputTokens || 0) || 0;
    const thought = Number(tokenUsage.thoughtTokens || 0) || 0;
    const total = Number(tokenUsage.totalTokens || 0) || (input + output + thought);

    stats.todayTokens += total;
    stats.todayInputTokens += input;
    stats.todayOutputTokens += output;
    stats.todayRequests += 1;
    stats.allTimeTokens += total;
    stats.allTimeRequests += 1;
    stats.lastRequest = {
      inputTokens: input,
      outputTokens: output,
      thoughtTokens: thought,
      totalTokens: total,
      embeddedDocsCount: Number(tokenUsage.embeddedDocsCount || 0) || 0,
      model: model || this.getAiConfig().geminiModel,
      timestamp: new Date().toISOString()
    };

    const { contextWindowTokens, ...persisted } = stats;
    this.storage.writeJson('token_stats.json', persisted);
    return stats;
  }

  getPublicAiStatus() {
    const cfg = this.getAiConfig();
    const key = cfg.geminiApiKey;
    const masked = key
      ? (key.length > 10 ? `${key.slice(0, 6)}...${key.slice(-4)}` : '••••••')
      : '';

    return {
      localSemanticEnabled: cfg.localSemanticEnabled,
      geminiFallbackEnabled: cfg.geminiFallbackEnabled,
      geminiConfigured: Boolean(key),
      geminiKeyMasked: masked,
      geminiModel: cfg.geminiModel,
      localSemantic: this.localSemanticEngine.getStatus(),
      tokenStats: this.getTokenStats()
    };
  }

  /**
   * Detects user folders AND all mounted drives/volumes dynamically on ANY PC (Windows/macOS/Linux)
   * without hardcoded user paths or machine-specific assumptions.
   */
  getPortablePcDirectories() {
    const candidates = [];
    const home = os.homedir();
    const bases = [
      home,
      process.env.USERPROFILE,
      process.env.OneDrive,
      process.env.OneDriveConsumer,
      process.env.OneDriveCommercial
    ].filter(Boolean);

    // 1. Priority user directories (Desktop, Documents, Downloads, Pictures, etc. + user home top-level folders)
    const subNames = ['Desktop', 'Escritorio', 'Documents', 'Documentos', 'Downloads', 'Descargas', 'Pictures', 'Imágenes', 'Videos', 'Music'];
    for (const base of bases) {
      for (const sub of subNames) {
        candidates.push(path.join(base, sub));
      }
      try {
        const entries = fs.readdirSync(base, { withFileTypes: true });
        for (const e of entries) {
          if (e.isDirectory() && !e.name.startsWith('.') && !SKIP_SYSTEM_DIRS.has(e.name.toLowerCase())) {
            candidates.push(path.join(base, e.name));
          }
        }
      } catch {
        // Ignore inaccessible base directory
      }
    }

    // 2. All local drives / volumes on the PC (e.g. C:\, D:\, E:\ on Windows; /Volumes or /mnt on POSIX)
    if (process.platform === 'win32') {
      for (let code = 67; code <= 90; code++) { // C: .. Z:
        const driveRoot = `${String.fromCharCode(code)}:\\`;
        try {
          if (!fs.existsSync(driveRoot)) continue;
          const entries = fs.readdirSync(driveRoot, { withFileTypes: true });
          for (const e of entries) {
            if (e.name.startsWith('.') || e.name.startsWith('$')) continue;
            if (e.isDirectory() && !SKIP_SYSTEM_DIRS.has(e.name.toLowerCase())) {
              candidates.push(path.join(driveRoot, e.name));
            }
          }
        } catch {
          // Ignore unready optical/network drives
        }
      }
    } else {
      for (const volRoot of ['/Volumes', '/mnt', '/media']) {
        try {
          if (!fs.existsSync(volRoot)) continue;
          const entries = fs.readdirSync(volRoot, { withFileTypes: true });
          for (const e of entries) {
            if (e.isDirectory() && !e.name.startsWith('.')) {
              candidates.push(path.join(volRoot, e.name));
            }
          }
        } catch {
          // Ignore
        }
      }
    }

    const resolvedRoot = path.resolve(rootDir);
    const rootKey = process.platform === 'win32' ? resolvedRoot.toLowerCase() : resolvedRoot;
    const resolvedWorkspace = path.resolve(this.workspaceDir);
    const workspaceKey = process.platform === 'win32' ? resolvedWorkspace.toLowerCase() : resolvedWorkspace;
    const seen = new Set();
    const existing = [];

    for (const dir of candidates) {
      try {
        const resolved = path.resolve(dir);
        const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        if (seen.has(key) || key === rootKey || key === workspaceKey) continue;
        if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
          seen.add(key);
          existing.push(resolved);
        }
      } catch {
        // Ignore inaccessible OS directories
      }
    }
    return existing;
  }

  getSystemScanConfig() {
    const settings = this.storage.readJson('settings.json', {});
    const scanSystemFolders = settings.scanSystemFolders !== undefined
      ? Boolean(settings.scanSystemFolders)
      : !this.isTestMode;
    const monitoredFolders = Array.isArray(settings.monitoredFolders) ? settings.monitoredFolders : [];
    const detectedPcFolders = this.getPortablePcDirectories();

    const rawActive = [
      ...(scanSystemFolders ? detectedPcFolders : []),
      ...monitoredFolders
    ];

    const seen = new Set();
    const validFolders = [];
    for (const dir of rawActive) {
      try {
        const resolved = path.resolve(dir);
        const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        if (seen.has(key)) continue;
        if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
          seen.add(key);
          validFolders.push(resolved);
        }
      } catch {
        // Ignore invalid/unmounted paths
      }
    }

    // Remove nested folders if their parent is already scanned to prevent duplicate indexing
    const topLevelFolders = validFolders.filter(folder => {
      const fKey = process.platform === 'win32' ? folder.toLowerCase() : folder;
      return !validFolders.some(other => {
        if (other === folder) return false;
        const oKey = process.platform === 'win32' ? other.toLowerCase() : other;
        return fKey.startsWith(oKey + path.sep);
      });
    });

    return {
      scanSystemFolders,
      monitoredFolders,
      detectedPcFolders,
      activeFolders: topLevelFolders
    };
  }

  buildSystemDocRecord(resolved, folderLabel, stat, cache, newCache, rootDirPath = null) {
    const pathKey = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    const ext = path.extname(resolved).toLowerCase();

    if (
      IGNORED_BINARY_EXTENSIONS.has(ext) ||
      IGNORED_OS_FILES.has(path.basename(resolved).toLowerCase()) ||
      !DOCUMENT_EXTENSIONS.has(ext)
    ) {
      return null;
    }

    const parentDir = path.dirname(resolved);
    const parentFolder = path.basename(parentDir) || folderLabel;
    let subfolder = '';
    if (rootDirPath) {
      const rel = path.relative(rootDirPath, parentDir);
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
        subfolder = rel;
      }
    }

    const cached = cache[pathKey];
    let content = '';
    let summary = '';
    let hash = '';
    const CACHE_VER = 3;

    if (cached && cached.cacheVer === CACHE_VER && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
      content = cached.content || '';
      summary = cached.summary || '';
      hash = cached.hash || '';
    } else if (stat.size <= MAX_SYSTEM_FILE_SIZE) {
      hash = DocumentExtractor.computeFileHash(resolved) || '';
      content = DocumentExtractor.extractContent(resolved) || '';
      summary = DocumentExtractor.generateBriefSummary(content);
    } else {
      hash = crypto.createHash('sha256').update(`${resolved}:${stat.size}:${stat.mtimeMs}`).digest('hex');
      summary = `Archivo en PC (${ext || 'documento'}, ${(stat.size / (1024 * 1024)).toFixed(1)} MB)`;
    }

    newCache[pathKey] = { cacheVer: CACHE_VER, mtimeMs: stat.mtimeMs, size: stat.size, hash, summary, content };

    const subfolderTags = subfolder
      ? subfolder.split(/[/\\]+/).map(s => s.trim().toLowerCase()).filter(Boolean)
      : [];
    const tags = Array.from(new Set([
      'sistema',
      folderLabel.toLowerCase(),
      parentFolder.toLowerCase(),
      ...subfolderTags,
      ext.replace('.', '')
    ].filter(Boolean)));

    const pathId = crypto.createHash('sha1').update(pathKey).digest('hex').slice(0, 10);
    return {
      id: 'sys_' + pathId,
      originalName: path.basename(resolved),
      normalizedName: path.basename(resolved),
      path: resolved,
      size: stat.size,
      modifiedAt: stat.mtime.toISOString(),
      extension: ext,
      category: parentFolder,
      folder: folderLabel,
      parentFolder,
      subfolder,
      isSystem: true,
      inInbox: false,
      tags,
      hash,
      summary,
      content
    };
  }

  collectSystemDocuments(activeFolders) {
    const cache = this.storage.readJson('system_index_cache.json', {});
    const newCache = {};
    const systemDocs = [];
    const seenPaths = new Set();
    const resolvedAppRoot = path.resolve(rootDir);
    const appRootKey = process.platform === 'win32' ? resolvedAppRoot.toLowerCase() : resolvedAppRoot;
    const resolvedWorkspace = path.resolve(this.workspaceDir);
    const workspaceKey = process.platform === 'win32' ? resolvedWorkspace.toLowerCase() : resolvedWorkspace;

    const indexSingleSystemFile = (fullPath, folderLabel, rootDirPath = null) => {
      try {
        const resolved = path.resolve(fullPath);
        const pathKey = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        if (seenPaths.has(pathKey)) return;
        const stat = fs.statSync(resolved);
        if (!stat.isFile()) return;
        seenPaths.add(pathKey);
        const doc = this.buildSystemDocRecord(resolved, folderLabel, stat, cache, newCache, rootDirPath);
        if (doc) systemDocs.push(doc);
      } catch {
        // Ignore locked or unreadable system files
      }
    };

    const walkSystemDir = (dirPath, rootFolderLabel, depth = 0, rootDirPath = dirPath) => {
      if (depth > 7) return;
      let entries;
      try {
        entries = fs.readdirSync(dirPath, { withFileTypes: true });
      } catch {
        return;
      }

      for (const entry of entries) {
        if (entry.name.startsWith('.') || IGNORED_OS_FILES.has(entry.name.toLowerCase())) continue;
        const fullPath = path.join(dirPath, entry.name);
        const resolved = path.resolve(fullPath);
        const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;

        if (entry.isDirectory()) {
          if (
            key === appRootKey ||
            key === workspaceKey ||
            SKIP_SYSTEM_DIRS.has(entry.name.toLowerCase()) ||
            SKIP_DIR_REGEX.test(entry.name)
          ) continue;
          walkSystemDir(resolved, rootFolderLabel, depth + 1, rootDirPath);
        } else if (entry.isFile()) {
          indexSingleSystemFile(resolved, rootFolderLabel, rootDirPath);
        }
      }
    };

    for (const sysDir of activeFolders) {
      const label = path.basename(sysDir) || sysDir;
      walkSystemDir(sysDir, label, 0, sysDir);
    }

    // Also include root app documentation files + drive root files outside isolated tests
    if (!this.isTestMode) {
      for (const docFile of ['DIAGRAMA_DE_PROCESOS.md', 'README.md']) {
        const candidate = path.join(rootDir, docFile);
        if (fs.existsSync(candidate)) {
          indexSingleSystemFile(candidate, 'Documentación App', rootDir);
        }
      }
    }

    this.storage.writeJsonCompact('system_index_cache.json', newCache);
    return systemDocs;
  }

  async startBackgroundPcScan(classifiedDocs, unclassifiedInbox) {
    const token = ++this._scanToken;
    const { activeFolders } = this.getSystemScanConfig();

    this.indexingStatus = {
      inProgress: true,
      scannedFiles: 0,
      currentFolder: activeFolders[0] || '',
      lastCompletedAt: this.indexingStatus.lastCompletedAt
    };

    const cache = this.storage.readJson('system_index_cache.json', {});
    const newCache = {};
    const systemDocs = [];
    const seenPaths = new Set();
    const resolvedAppRoot = path.resolve(rootDir);
    const appRootKey = process.platform === 'win32' ? resolvedAppRoot.toLowerCase() : resolvedAppRoot;
    const resolvedWorkspace = path.resolve(this.workspaceDir);
    const workspaceKey = process.platform === 'win32' ? resolvedWorkspace.toLowerCase() : resolvedWorkspace;

    const yieldLoop = () => new Promise(resolve => setImmediate(resolve));

    const indexOne = (fullPath, folderLabel, rootDirPath = null) => {
      try {
        const resolved = path.resolve(fullPath);
        const pathKey = process.platform === 'win32' ? resolved.toLowerCase() : resolved;
        if (seenPaths.has(pathKey)) return;
        const stat = fs.statSync(resolved);
        if (!stat.isFile()) return;
        seenPaths.add(pathKey);
        const doc = this.buildSystemDocRecord(resolved, folderLabel, stat, cache, newCache, rootDirPath);
        if (doc) {
          systemDocs.push(doc);
          this.indexingStatus.scannedFiles = systemDocs.length;
        }
      } catch {
        // Ignore locked files
      }
    };

    // Include root app documentation files
    for (const docFile of ['DIAGRAMA_DE_PROCESOS.md', 'README.md']) {
      const candidate = path.join(rootDir, docFile);
      if (fs.existsSync(candidate)) {
        indexOne(candidate, 'Documentación App', rootDir);
      }
    }

    const queue = activeFolders.map(dir => ({
      dir,
      rootDirPath: dir,
      label: path.basename(dir) || dir,
      depth: 0
    }));

    let ops = 0;
    while (queue.length > 0) {
      if (token !== this._scanToken) return; // Superseded by a newer scan
      const { dir, rootDirPath, label, depth } = queue.shift();
      this.indexingStatus.currentFolder = dir;

      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }

      for (const entry of entries) {
        if (token !== this._scanToken) return;
        if (entry.name.startsWith('.') || IGNORED_OS_FILES.has(entry.name.toLowerCase())) continue;
        const fullPath = path.join(dir, entry.name);
        const resolved = path.resolve(fullPath);
        const key = process.platform === 'win32' ? resolved.toLowerCase() : resolved;

        if (entry.isDirectory()) {
          if (
            depth < 7 &&
            key !== appRootKey &&
            key !== workspaceKey &&
            !SKIP_SYSTEM_DIRS.has(entry.name.toLowerCase()) &&
            !SKIP_DIR_REGEX.test(entry.name)
          ) {
            queue.push({ dir: resolved, rootDirPath, label, depth: depth + 1 });
          }
        } else if (entry.isFile()) {
          indexOne(resolved, label, rootDirPath);
        }

        ops++;
        if (ops % 40 === 0) {
          await yieldLoop();
        }
        if (systemDocs.length > 0 && systemDocs.length % 500 === 0 && ops % 40 === 0) {
          this.storage.writeJsonCompact('system_docs.json', systemDocs);
          const partialCentralized = [
            ...classifiedDocs,
            ...this.buildInboxSearchDocs(unclassifiedInbox),
            ...systemDocs
          ];
          this.setCentralizedDocsCache(partialCentralized);
          this.searchEngine.indexDocuments(partialCentralized);
        }
      }
    }

    if (token !== this._scanToken) return;

    this.storage.writeJsonCompact('system_index_cache.json', newCache);
    this.storage.writeJsonCompact('system_docs.json', systemDocs);
    const allCentralized = [
      ...classifiedDocs,
      ...this.buildInboxSearchDocs(unclassifiedInbox),
      ...systemDocs
    ];
    this.setCentralizedDocsCache(allCentralized);
    this.searchEngine.indexDocuments(allCentralized);

    this.indexingStatus = {
      inProgress: false,
      scannedFiles: systemDocs.length,
      currentFolder: '',
      lastCompletedAt: new Date().toISOString()
    };

    // Actualizar vectores de IA Local automáticamente en lotes pequeños sin bloquear peticiones HTTP
    if (!this.isTestMode && this.getAiConfig().localSemanticEnabled && this.localSemanticEngine.isModelCachedOnDisk()) {
      this.localSemanticEngine.ensureDocumentsIndexed(allCentralized, { allowDownload: false, maxNewDocs: 5 }).catch(() => { });
    }
  }

  getRealUserFolders() {
    try {
      const entries = fs.readdirSync(this.workspaceDir, { withFileTypes: true });
      return entries
        .filter(e => e.isDirectory() && !SYSTEM_DIRS.has(e.name))
        .map(e => e.name);
    } catch {
      return [];
    }
  }

  sanitizeFolderName(rawName) {
    const clean = (rawName || '').trim().replace(/[<>:"/\\|?*]+/g, '_').replace(/^\.+|\.+$/g, '').trim();
    if (!clean || SYSTEM_DIRS.has(clean.toLowerCase()) || SYSTEM_DIRS.has(clean)) {
      return '';
    }
    return clean;
  }

  collectFolderFiles(folderDir, baseDir = folderDir) {
    const collected = [];
    const entries = fs.readdirSync(folderDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.name.startsWith('.') || IGNORED_OS_FILES.has(entry.name.toLowerCase())) {
        continue;
      }
      const fullPath = path.join(folderDir, entry.name);
      if (entry.isDirectory()) {
        collected.push(...this.collectFolderFiles(fullPath, baseDir));
      } else if (entry.isFile()) {
        const relDir = path.relative(baseDir, folderDir);
        collected.push({ fullPath, subfolder: relDir || '' });
      }
    }
    return collected;
  }

  buildInboxSearchDocs(unclassifiedInbox) {
    return unclassifiedInbox.map(item => ({
      id: item.id,
      originalName: item.originalName,
      normalizedName: item.originalName,
      path: item.path,
      size: item.size,
      modifiedAt: item.addedAt,
      extension: path.extname(item.originalName || '').toLowerCase(),
      category: 'Bandeja de Entrada',
      folder: 'Bandeja de Entrada',
      inInbox: true,
      tags: ['inbox', path.extname(item.originalName || '').replace('.', '')].filter(Boolean),
      hash: item.hash,
      summary: DocumentExtractor.generateBriefSummary(item.content),
      content: item.content || ''
    }));
  }

  isValidSystemDoc(doc) {
    if (!doc) return false;
    const ext = (doc.extension || path.extname(doc.originalName || doc.path || '')).toLowerCase();
    if (!DOCUMENT_EXTENSIONS.has(ext) || IGNORED_BINARY_EXTENSIONS.has(ext)) return false;
    const normalizedPath = String(doc.path || '').replace(/\\/g, '/').toLowerCase();
    if (/\/(java|jdk[^/]*|jre[^/]*|sts-[\d.]+[^/]*|eclipse|plugins|features|node_modules|windowsapps)\//.test(normalizedPath)) {
      return false;
    }
    return true;
  }

  setCentralizedDocsCache(docs = []) {
    this._centralizedDocsCache = docs;
    this._centralizedById = new Map();
    this._centralizedByPath = new Map();
    for (const d of docs) {
      if (d?.id) this._centralizedById.set(d.id, d);
      if (d?.path) {
        const res = path.resolve(d.path);
        const key = process.platform === 'win32' ? res.toLowerCase() : res;
        this._centralizedByPath.set(key, d);
      }
    }
  }

  getAllCentralizedDocuments() {
    if (Array.isArray(this._centralizedDocsCache)) {
      return this._centralizedDocsCache;
    }
    const classifiedDocs = this.storage.readJson('documents.json', []);
    const inbox = this.storage.readJson('inbox.json', []);
    const systemDocs = this.storage.readJson('system_docs.json', []).filter(d => this.isValidSystemDoc(d));
    const all = [...classifiedDocs, ...this.buildInboxSearchDocs(inbox), ...systemDocs];
    this.setCentralizedDocsCache(all);
    return all;
  }

  findCentralizedDocument({ documentId = '', filePath = '' } = {}) {
    if (!Array.isArray(this._centralizedDocsCache)) {
      this.getAllCentralizedDocuments();
    }
    if (documentId && this._centralizedById.has(documentId)) {
      return this._centralizedById.get(documentId);
    }
    if (filePath) {
      const res = path.resolve(filePath);
      const key = process.platform === 'win32' ? res.toLowerCase() : res;
      if (this._centralizedByPath.has(key)) {
        return this._centralizedByPath.get(key);
      }
    }
    return null;
  }

  initSystem() {
    this.reindexAll({ syncSystem: false });
  }

  reindexAll(options = {}) {
    const { syncSystem = false, skipSystem = false } = options || {};
    const userFolders = this.getRealUserFolders();
    const classifiedDocs = [];
    const unclassifiedInbox = [];

    // 1. Escanear carpetas reales en la PC con TODOS sus documentos cargados (cualquier formato)
    for (const folderName of userFolders) {
      const folderPath = path.join(this.workspaceDir, folderName);
      try {
        const files = this.collectFolderFiles(folderPath);
        for (const { fullPath, subfolder } of files) {
          const processed = DocumentExtractor.processFile(fullPath, folderName, [folderName.toLowerCase()]);
          processed.folder = folderName;
          processed.subfolder = subfolder;
          processed.inInbox = false;
          classifiedDocs.push(processed);
        }
      } catch (err) {
        console.warn(`Error leyendo carpeta ${folderName}:`, err.message);
      }
    }

    // 2. Archivos sueltos en el directorio raíz del workspace que aún NO se han clasificado en carpetas (Inbox)
    try {
      const rootFiles = fs.readdirSync(this.workspaceDir);
      for (const file of rootFiles) {
        if (ROOT_PROJECT_FILES.has(file) || file.startsWith('.') || IGNORED_OS_FILES.has(file.toLowerCase())) {
          continue;
        }
        const fullPath = path.join(this.workspaceDir, file);
        const stat = fs.statSync(fullPath);
        if (stat.isFile()) {
          const ext = path.extname(file).toLowerCase();
          if (DOCUMENT_EXTENSIONS.has(ext)) {
            const hash = DocumentExtractor.computeFileHash(fullPath);
            const content = DocumentExtractor.extractContent(fullPath);

            // Sugerencia de la IA EN FUNCIÓN DE LOS DOCUMENTOS YA CARGADOS
            const suggestion = AiAgentAssistant.suggestClassification({
              originalName: file,
              path: fullPath,
              content,
              modifiedAt: stat.mtime.toISOString()
            }, classifiedDocs, userFolders);

            unclassifiedInbox.push({
              id: 'inbox_' + hash.slice(0, 8),
              originalName: file,
              path: fullPath,
              size: stat.size,
              extension: ext,
              hash,
              content,
              suggestion,
              addedAt: stat.mtime.toISOString()
            });
          }
        }
      }
    } catch (err) {
      console.warn('Error escaneando inbox:', err.message);
    }

    // 3. Carpetas y unidades portátiles del PC
    const { activeFolders } = this.getSystemScanConfig();
    let systemDocs = this.storage.readJson('system_docs.json', []).filter(d => this.isValidSystemDoc(d));

    if (syncSystem) {
      systemDocs = this.collectSystemDocuments(activeFolders);
      this.storage.writeJsonCompact('system_docs.json', systemDocs);
    }

    this.storage.writeJson('documents.json', classifiedDocs);
    this.storage.writeJson('inbox.json', unclassifiedInbox);

    // Índice centralizado único: todas las carpetas de la app + bandeja de entrada + archivos del PC
    const centralizedDocs = [...classifiedDocs, ...this.buildInboxSearchDocs(unclassifiedInbox), ...systemDocs];
    this.setCentralizedDocsCache(centralizedDocs);
    this.searchEngine.indexDocuments(centralizedDocs);

    // Si el modelo semántico local ya está descargado en disco, actualizar vectores en lotes pequeños sin bloquear
    if (!this.isTestMode && this.getAiConfig().localSemanticEnabled && this.localSemanticEngine.isModelCachedOnDisk()) {
      this.localSemanticEngine.ensureDocumentsIndexed(centralizedDocs, { allowDownload: false, maxNewDocs: 5 }).catch(() => { });
    }

    // En modo asíncrono, lanzar escaneo completo del PC en segundo plano sin bloquear el arranque
    if (!syncSystem && !skipSystem && (activeFolders.length > 0 || !this.isTestMode)) {
      this.startBackgroundPcScan(classifiedDocs, unclassifiedInbox).catch(err => {
        console.warn('Error en escaneo de segundo plano del PC:', err.message);
        this.indexingStatus.inProgress = false;
      });
    }

    return {
      classifiedCount: classifiedDocs.length,
      inboxCount: unclassifiedInbox.length,
      systemCount: systemDocs.length,
      foldersCount: userFolders.length
    };
  }

  startServer() {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        this.lastHeartbeat = Date.now();
        this.hasSeenHeartbeat = true;
        this.handleHttpRequest(req, res).catch((err) => {
          console.error('Error manejando petición HTTP:', err?.message || err);
          try {
            if (!res.headersSent) {
              res.writeHead(500, { 'Content-Type': 'application/json' });
            }
            if (!res.writableEnded) {
              res.end(JSON.stringify({ ok: false, error: err?.message || 'Error interno del servidor' }));
            }
          } catch {
            // Ignorar si la conexión ya se cerró
          }
        });
      });

      this.server.listen(this.port, '127.0.0.1', () => {
        console.log(`=======================================================`);
        console.log(` Gestor Documental con Agente IA - Activo`);
        console.log(` Interfaz Local: http://127.0.0.1:${this.port}`);
        console.log(`=======================================================`);
        resolve(this.port);
      });

      this.server.on('error', (err) => {
        if (err.code === 'EADDRINUSE') {
          this.port += 1;
          this.server.listen(this.port, '127.0.0.1', () => resolve(this.port));
        } else {
          reject(err);
        }
      });
    });
  }

  async handleHttpRequest(req, res) {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS, PUT, DELETE');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');

    if (req.method === 'OPTIONS') {
      res.writeHead(200);
      res.end();
      return;
    }

    const urlObj = new URL(req.url, `http://localhost:${this.port}`);
    const pathname = urlObj.pathname;

    // Heartbeat ping
    if (pathname === '/api/heartbeat') {
      this.lastHeartbeat = Date.now();
      this.hasSeenHeartbeat = true;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        status: 'alive',
        time: this.lastHeartbeat,
        buildSignature: SERVER_BUILD_SIGNATURE
      }));
      return;
    }

    if (pathname === '/api/shutdown' && req.method === 'POST') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      setTimeout(() => {
        if (this.server) {
          this.server.close(() => process.exit(0));
        } else {
          process.exit(0);
        }
      }, 80);
      return;
    }

    // 1. Carpetas REALES en la PC
    if (pathname === '/api/folders' && req.method === 'GET') {
      const userFolders = this.getRealUserFolders();
      const docs = this.storage.readJson('documents.json', []);

      const folderList = userFolders.map(name => {
        const fullPath = path.join(this.workspaceDir, name);
        const count = docs.filter(d => d.folder === name).length;
        return { name, path: fullPath, count };
      });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(folderList));
      return;
    }

    // 2. Crear una nueva carpeta en la PC
    if (pathname === '/api/folders/create' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const cleanName = this.sanitizeFolderName(body.folderName);

      if (!cleanName) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Nombre de carpeta inválido o reservado.' }));
        return;
      }

      const targetPath = path.join(this.workspaceDir, cleanName);
      if (fs.existsSync(targetPath)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `La carpeta "${cleanName}" ya existe en la PC.` }));
        return;
      }

      try {
        fs.mkdirSync(targetPath, { recursive: true });
        this.reindexAll();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, folderName: cleanName, path: targetPath }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 2b. Renombrar una carpeta existente con el nombre asignado por el usuario
    if (pathname === '/api/folders/rename' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const oldName = this.sanitizeFolderName(body.oldName);
      const newName = this.sanitizeFolderName(body.newName);

      if (!oldName || !newName) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Nombre de carpeta inválido o reservado.' }));
        return;
      }

      const oldPath = path.join(this.workspaceDir, oldName);
      const newPath = path.join(this.workspaceDir, newName);

      if (!fs.existsSync(oldPath)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `La carpeta "${oldName}" no existe.` }));
        return;
      }

      if (oldName !== newName && fs.existsSync(newPath)) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `Ya existe una carpeta llamada "${newName}".` }));
        return;
      }

      try {
        if (oldName !== newName) {
          fs.renameSync(oldPath, newPath);
        }
        this.reindexAll();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, oldName, newName, path: newPath }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 2c. Eliminar una carpeta del agente (de forma segura: mueve archivos al Inbox si el usuario lo pide)
    if (pathname === '/api/folders/delete' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const cleanName = this.sanitizeFolderName(body.folderName);
      if (!cleanName) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Nombre de carpeta inválido o reservado.' }));
        return;
      }

      const folderPath = path.join(this.workspaceDir, cleanName);
      if (!fs.existsSync(folderPath) || !fs.statSync(folderPath).isDirectory()) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: `La carpeta "${cleanName}" no existe.` }));
        return;
      }

      try {
        const filesInside = this.collectFolderFiles(folderPath, folderPath);
        const moveFilesToInbox = body.moveFilesToInbox !== false;
        let movedToInboxCount = 0;

        if (filesInside.length > 0 && !moveFilesToInbox && !body.forceDeleteFiles) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            error: `La carpeta "${cleanName}" contiene ${filesInside.length} archivo(s).`,
            fileCount: filesInside.length
          }));
          return;
        }

        if (filesInside.length > 0 && moveFilesToInbox) {
          for (const item of filesInside) {
            const baseName = path.basename(item.fullPath);
            let destPath = path.join(this.workspaceDir, baseName);
            if (fs.existsSync(destPath)) {
              const ext = path.extname(baseName);
              const stem = path.basename(baseName, ext);
              destPath = path.join(this.workspaceDir, `${stem}_${Date.now()}${ext}`);
            }
            fs.copyFileSync(item.fullPath, destPath);
            fs.unlinkSync(item.fullPath);
            movedToInboxCount++;
          }
        }

        fs.rmSync(folderPath, { recursive: true, force: true });
        this.reindexAll({ skipSystem: true });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          folderName: cleanName,
          movedToInboxCount
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 3. Subir una Carpeta completa con archivos (cualquier formato) al nombre asignado por el usuario
    if (pathname === '/api/folders/upload' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const cleanFolderName = this.sanitizeFolderName(body.folderName || 'Carpeta_Subida');
      if (!cleanFolderName) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Nombre de carpeta inválido o reservado.' }));
        return;
      }

      const targetFolderDir = path.join(this.workspaceDir, cleanFolderName);

      if (!fs.existsSync(targetFolderDir)) {
        fs.mkdirSync(targetFolderDir, { recursive: true });
      }

      const files = body.files || [];
      let savedCount = 0;

      for (const f of files) {
        if (!f.name) continue;
        // Preservar subcarpetas relativas de forma segura si existen
        const relSegments = (f.relativePath || '')
          .split(/[/\\]+/)
          .filter(Boolean)
          .slice(1, -1)
          .map(seg => seg.replace(/[<>:"/\\|?*]+/g, '_'))
          .filter(seg => seg && seg !== '.' && seg !== '..');

        const destDir = relSegments.length > 0
          ? path.join(targetFolderDir, ...relSegments)
          : targetFolderDir;

        if (!fs.existsSync(destDir)) {
          fs.mkdirSync(destDir, { recursive: true });
        }

        const safeFileName = path.basename(f.name).replace(/[<>:"/\\|?*]+/g, '_');
        if (!safeFileName || IGNORED_OS_FILES.has(safeFileName.toLowerCase())) continue;

        const filePath = path.join(destDir, safeFileName);
        const fileContent = f.base64 ? Buffer.from(f.base64, 'base64') : (f.content || '');
        fs.writeFileSync(filePath, fileContent);
        savedCount++;
      }

      this.reindexAll();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, folderName: cleanFolderName, savedCount }));
      return;
    }

    // 4. Subir uno o varios documentos (cualquier formato: .doc, .docx, .pdf, etc.)
    if (pathname === '/api/documents/upload' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const rawFolderName = (body.folderName || '').trim();
      const sendToInbox = !rawFolderName || rawFolderName === '__INBOX__';
      const cleanFolderName = sendToInbox ? '' : this.sanitizeFolderName(rawFolderName);

      if (!sendToInbox && !cleanFolderName) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Nombre de carpeta inválido o reservado.' }));
        return;
      }

      const targetDir = cleanFolderName ? path.join(this.workspaceDir, cleanFolderName) : this.workspaceDir;
      if (!fs.existsSync(targetDir)) {
        fs.mkdirSync(targetDir, { recursive: true });
      }

      const incomingFiles = Array.isArray(body.files) && body.files.length > 0
        ? body.files
        : [{ fileName: body.fileName || 'documento_subido.txt', content: body.content, base64: body.base64 }];

      const savedFiles = [];
      for (const f of incomingFiles) {
        const rawFileName = f.fileName || f.name || 'documento_subido.txt';
        const cleanFileName = path.basename(rawFileName.trim()).replace(/[<>:"/\\|?*]+/g, '_');
        if (!cleanFileName) continue;

        const filePath = path.join(targetDir, cleanFileName);
        const fileData = f.base64 ? Buffer.from(f.base64, 'base64') : (f.content || '');
        fs.writeFileSync(filePath, fileData);
        savedFiles.push({ fileName: cleanFileName, filePath });
      }

      this.reindexAll();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        uploadedCount: savedFiles.length,
        targetFolder: cleanFolderName || null,
        fileName: savedFiles[0]?.fileName,
        filePath: savedFiles[0]?.filePath,
        files: savedFiles
      }));
      return;
    }

    // 4b. Mover/reorganizar un documento existente a otra carpeta asignada por el usuario
    if (pathname === '/api/documents/move' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const { documentId, filePath: sourcePath, targetFolder, targetName } = body;
      const cleanFolderName = this.sanitizeFolderName(targetFolder);

      if (!cleanFolderName) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Nombre de carpeta destino inválido.' }));
        return;
      }

      const allDocs = this.getAllCentralizedDocuments();
      const doc = allDocs.find(d => d.id === documentId || d.path === sourcePath);
      const actualSource = doc ? doc.path : sourcePath;

      if (!actualSource || !fs.existsSync(actualSource)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Documento de origen no encontrado.' }));
        return;
      }

      const folderDir = path.join(this.workspaceDir, cleanFolderName);
      if (!fs.existsSync(folderDir)) {
        fs.mkdirSync(folderDir, { recursive: true });
      }

      const finalName = path.basename((targetName || path.basename(actualSource)).trim()).replace(/[<>:"/\\|?*]+/g, '_');
      const targetPath = path.join(folderDir, finalName);

      try {
        const moveResult = this.safeFs.moveOrRename(
          actualSource,
          targetPath,
          doc?.id || documentId || 'doc_move',
          `Organizado en carpeta: ${cleanFolderName}`
        );

        // Si el archivo provenía del índice de archivos del PC (system_docs.json), retirarlo de ese listado para evitar duplicados o rutas obsoletas
        const systemDocs = this.storage.readJson('system_docs.json', []);
        const resolvedMoved = path.resolve(actualSource);
        const movedKey = process.platform === 'win32' ? resolvedMoved.toLowerCase() : resolvedMoved;
        const nextSystemDocs = systemDocs.filter(sd => {
          const sdResolved = path.resolve(sd.path || '');
          const sdKey = process.platform === 'win32' ? sdResolved.toLowerCase() : sdResolved;
          return sdKey !== movedKey;
        });
        if (nextSystemDocs.length !== systemDocs.length) {
          this.storage.writeJson('system_docs.json', nextSystemDocs);
        }

        this.reindexAll();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          targetFolder: cleanFolderName,
          targetPath: moveResult.newPath,
          operationId: moveResult.operationId
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 5. Status
    if (pathname === '/api/status' && req.method === 'GET') {
      const docs = this.storage.readJson('documents.json', []);
      const inbox = this.storage.readJson('inbox.json', []);
      const systemDocs = this.storage.readJson('system_docs.json', []);
      const folders = this.getRealUserFolders();
      const scanConfig = this.getSystemScanConfig();
      const settings = this.storage.readJson('settings.json', {});

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        appName: 'Gestor Documental con Agente IA',
        version: '1.0.0',
        dataDir: this.storage.getDataDirPath(),
        workspaceDir: this.workspaceDir,
        documentCount: docs.length,
        inboxCount: inbox.length,
        systemCount: systemDocs.length,
        totalIndexedCount: docs.length + inbox.length + systemDocs.length,
        foldersCount: folders.length,
        folders,
        scanSystemFolders: scanConfig.scanSystemFolders,
        monitoredFolders: scanConfig.monitoredFolders,
        detectedPcFolders: scanConfig.detectedPcFolders,
        activeSystemFolders: scanConfig.activeFolders,
        indexingStatus: this.indexingStatus,
        aiStatus: this.getPublicAiStatus(),
        theme: settings.theme === 'dark' ? 'dark' : 'light',
        lastBackup: settings.lastBackup || null
      }));
      return;
    }

    // 5b. Preferencia de Apariencia (Claro / Oscuro)
    if (pathname === '/api/settings/ui' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const settings = this.storage.readJson('settings.json', {});
      const theme = body.theme === 'dark' ? 'dark' : 'light';
      settings.theme = theme;
      this.storage.writeJson('settings.json', settings);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, theme }));
      return;
    }

    // 5d. Configuración de IA Híbrida (Local + Respaldo Gemini)
    if (pathname === '/api/settings/ai' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.getPublicAiStatus()));
      return;
    }

    if (pathname === '/api/settings/ai' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const settings = this.storage.readJson('settings.json', {});

      // IA Local siempre activa: nunca permitir desactivarla
      settings.localSemanticEnabled = true;

      if (typeof body.geminiFallbackEnabled === 'boolean') {
        settings.geminiFallbackEnabled = body.geminiFallbackEnabled;
      }
      if (typeof body.geminiModel === 'string' && body.geminiModel.trim()) {
        settings.geminiModel = body.geminiModel.trim();
      }
      if (body.clearGeminiKey) {
        delete settings.geminiApiKey;
      } else if (typeof body.geminiApiKey === 'string' && body.geminiApiKey.trim()) {
        settings.geminiApiKey = body.geminiApiKey.trim();
      }

      this.storage.writeJson('settings.json', settings);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, ...this.getPublicAiStatus() }));
      return;
    }

    if (pathname === '/api/ai/test-gemini' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const keyToTest = (body.apiKey || '').trim() || this.getAiConfig().geminiApiKey;
      const result = await this.geminiClient.testConnection(keyToTest);
      res.writeHead(result.ok ? 200 : 400, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
      return;
    }

    if (pathname === '/api/ai/local-model/prepare' && req.method === 'POST') {
      const allDocs = this.getAllCentralizedDocuments();
      const result = await this.localSemanticEngine.prepareModelAndIndex(allDocs);
      res.writeHead(result.success ? 200 : 500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
      return;
    }

    // 5c. Documentos detectados en el PC (para Explorador)
    if (pathname === '/api/system-documents' && req.method === 'GET') {
      const systemDocs = this.storage.readJson('system_docs.json', []);
      const limit = Math.min(1000, Math.max(1, Number(urlObj.searchParams.get('limit') || 200)));
      const offset = Math.max(0, Number(urlObj.searchParams.get('offset') || 0));
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        total: systemDocs.length,
        items: systemDocs.slice(offset, offset + limit)
      }));
      return;
    }

    // 5b. Configuración portátil de carpetas del sistema monitoreadas en la PC
    if (pathname === '/api/settings/folders' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(this.getSystemScanConfig()));
      return;
    }

    if (pathname === '/api/settings/folders' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const settings = this.storage.readJson('settings.json', {});
      let monitored = Array.isArray(settings.monitoredFolders) ? [...settings.monitoredFolders] : [];

      if (typeof body.scanSystemFolders === 'boolean') {
        settings.scanSystemFolders = body.scanSystemFolders;
      }

      if (body.addFolder) {
        const candidate = path.resolve(String(body.addFolder).trim());
        if (!fs.existsSync(candidate) || !fs.statSync(candidate).isDirectory()) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: `La carpeta no existe en esta PC: ${candidate}` }));
          return;
        }
        const exists = monitored.some(f => f.toLowerCase() === candidate.toLowerCase());
        if (!exists) monitored.push(candidate);
      }

      if (body.removeFolder) {
        const target = path.resolve(String(body.removeFolder).trim()).toLowerCase();
        monitored = monitored.filter(f => path.resolve(f).toLowerCase() !== target);
      }

      settings.monitoredFolders = monitored;
      this.storage.writeJson('settings.json', settings);
      const shouldScanAsync = !this.isTestMode && (settings.scanSystemFolders !== false);
      const reindexStats = this.reindexAll({ syncSystem: !shouldScanAsync });

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        success: true,
        ...this.getSystemScanConfig(),
        ...reindexStats,
        indexingInProgress: this.indexingStatus.inProgress
      }));
      return;
    }

    // 6. Documentos clasificados
    if (pathname === '/api/documents' && req.method === 'GET') {
      const docs = this.storage.readJson('documents.json', []);
      const folderFilter = urlObj.searchParams.get('folder');

      let filtered = docs;
      if (folderFilter && folderFilter !== 'all') {
        filtered = filtered.filter(d => d.folder === folderFilter);
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(filtered));
      return;
    }

    // 7. Bandeja de Entrada (Inbox) - Solo archivos sin clasificar
    if (pathname === '/api/inbox' && req.method === 'GET') {
      const inbox = this.storage.readJson('inbox.json', []);
      const classifiedDocs = this.storage.readJson('documents.json', []);
      const userFolders = this.getRealUserFolders();

      // Refrescar sugerencias con los documentos REALES ya clasificados en carpetas
      const enriched = inbox.map(item => ({
        ...item,
        suggestion: AiAgentAssistant.suggestClassification({
          originalName: item.originalName,
          path: item.path,
          content: item.content
        }, classifiedDocs, userFolders)
      }));

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(enriched));
      return;
    }

    // 8. Aceptar sugerencia y clasificar archivo en carpeta
    if (pathname === '/api/inbox/accept' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const { id, targetFolder, targetName } = body;

      const inbox = this.storage.readJson('inbox.json', []);
      const itemIndex = inbox.findIndex(i => i.id === id);

      if (itemIndex === -1) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Archivo no encontrado en Inbox' }));
        return;
      }

      const item = inbox[itemIndex];
      const cleanFolderName = this.sanitizeFolderName(targetFolder || 'General');
      if (!cleanFolderName) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Nombre de carpeta inválido o reservado.' }));
        return;
      }
      const folderDir = path.join(this.workspaceDir, cleanFolderName);

      if (!fs.existsSync(folderDir)) {
        fs.mkdirSync(folderDir, { recursive: true });
      }

      const finalFileName = targetName || item.suggestion?.proposedName || item.originalName;
      const targetPath = path.join(folderDir, finalFileName);

      try {
        const moveResult = this.safeFs.moveOrRename(item.path, targetPath, item.id, `Clasificado en carpeta: ${cleanFolderName}`);
        this.reindexAll();

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          success: true,
          targetFolder: cleanFolderName,
          targetPath: moveResult.newPath,
          operationId: moveResult.operationId
        }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 9. Ignorar archivo del Inbox
    if (pathname === '/api/inbox/ignore' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const { id } = body;
      let inbox = this.storage.readJson('inbox.json', []);
      inbox = inbox.filter(i => i.id !== id);
      this.storage.writeJson('inbox.json', inbox);
      this._centralizedDocsCache = null;

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true }));
      return;
    }

    // 10. Búsqueda Centralizada (GET /api/search) y Consulta al Agente IA (POST /api/agent/query)
    if (pathname === '/api/search' && req.method === 'GET') {
      const q = (urlObj.searchParams.get('q') || '').trim();
      const folder = urlObj.searchParams.get('folder') || 'all';
      const includeInbox = urlObj.searchParams.get('includeInbox') !== 'false';
      const limit = Number(urlObj.searchParams.get('limit') || 50);

      const results = this.searchEngine.search(q, limit, 0.5, { folder, includeInbox });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        query: q,
        folder,
        includeInbox,
        totalFound: results.length,
        results
      }));
      return;
    }

    if (pathname === '/api/agent/query' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const query = body.query || '';
      const folder = body.folder || 'all';
      const includeInbox = body.includeInbox !== false;
      const formatFilter = body.formatFilter || 'auto';
      const allDocs = this.getAllCentralizedDocuments();
      const knownFolders = this.getRealUserFolders();
      const knownFolderPaths = {};
      for (const fName of knownFolders) {
        knownFolderPaths[fName] = path.join(this.workspaceDir, fName);
      }
      const aiConfig = this.getAiConfig();
      const answer = await AiAgentAssistant.processNaturalLanguageQueryAsync(query, this.searchEngine, allDocs, {
        folder,
        includeInbox,
        formatFilter,
        knownFolders,
        knownFolderPaths,
        localSemanticEngine: this.localSemanticEngine,
        localSemanticEnabled: aiConfig.localSemanticEnabled,
        allowLocalModelDownload: false,
        geminiClient: this.geminiClient,
        geminiApiKey: aiConfig.geminiApiKey,
        geminiFallbackEnabled: aiConfig.geminiFallbackEnabled,
        geminiModel: aiConfig.geminiModel,
        storage: this.storage
      });

      answer.tokenStats = answer.usedGemini
        ? this.recordGeminiTokenUsage(answer.tokenUsage, answer.geminiModel)
        : this.getTokenStats();

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(answer));
      return;
    }

    // 10b. Generar o devolver resumen local offline (100% offline, 0 tokens) bajo demanda al pulsar ⋯
    if (pathname === '/api/document/summary' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      const { documentId, filePath } = body || {};
      const targetPath = filePath ? path.resolve(filePath) : '';
      const matchedDoc = this.findCentralizedDocument({ documentId, filePath: targetPath });

      const resolvedFile = matchedDoc?.path ? path.resolve(matchedDoc.path) : targetPath;
      if (!matchedDoc || !resolvedFile || !fs.existsSync(resolvedFile) || !fs.statSync(resolvedFile).isFile()) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Documento no encontrado en el índice.' }));
        return;
      }

      const docHash = matchedDoc.hash || DocumentExtractor.computeFileHash(resolvedFile) || matchedDoc.id;
      const cacheKey = `${docHash}_local_v4`;
      const summaryCache = this.storage.readJson('summary_cache.json', {});

      if (summaryCache[cacheKey]?.summary) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ok: true,
          name: matchedDoc.originalName || path.basename(resolvedFile),
          ...summaryCache[cacheKey],
          cached: true
        }));
        return;
      }

      const fileExt = path.extname(resolvedFile).toLowerCase();
      let cleanContent = matchedDoc.content || '';
      const fileSizeBytes = (() => {
        try { return fs.statSync(resolvedFile).size; } catch { return 0; }
      })();
      const needsReextract = !cleanContent.trim()
        || /<\/?w:[a-z]+/i.test(cleanContent)
        || (fileExt === '.xlsx' && /SUM\(|E\d+F\d+|\d+\.\d{8,}/.test(cleanContent));
      if (needsReextract && fileSizeBytes <= 45 * 1024 * 1024) {
        try {
          cleanContent = DocumentExtractor.extractContent(resolvedFile) || cleanContent;
        } catch (err) {
          console.warn('No se pudo extraer texto para resumen:', err.message);
        }
      }

      const result = await AiAgentAssistant.summarizeDocumentAsync(matchedDoc, cleanContent);

      summaryCache[cacheKey] = {
        summary: result.summary,
        usedGemini: false,
        engineLabel: result.engineLabel,
        modelUsed: null,
        generatedAt: new Date().toISOString()
      };
      this.storage.writeJson('summary_cache.json', summaryCache);

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        name: matchedDoc.originalName || path.basename(resolvedFile),
        ...result,
        cached: false
      }));
      return;
    }

    // 11a. Metadatos y vista previa enriquecida de un documento (extracto de página 1 + imagen embebida si es .docx/.odt)
    if (pathname === '/api/file/preview' && req.method === 'GET') {
      const requestedPath = urlObj.searchParams.get('path') || '';
      if (!requestedPath) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Ruta requerida' }));
        return;
      }

      const resolvedReq = path.resolve(requestedPath);
      const matchedDoc = this.findCentralizedDocument({ filePath: resolvedReq });

      if (!matchedDoc || !fs.existsSync(resolvedReq) || !fs.statSync(resolvedReq).isFile()) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Archivo no encontrado en el índice' }));
        return;
      }

      const stat = fs.statSync(resolvedReq);
      const ext = path.extname(resolvedReq).toLowerCase();
      const imageExts = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg']);
      const rawUrl = `/api/file/raw?path=${encodeURIComponent(resolvedReq)}`;

      if (imageExts.has(ext)) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          kind: 'image',
          name: path.basename(resolvedReq),
          extension: ext,
          size: stat.size,
          estimatedPages: 1,
          rawUrl
        }));
        return;
      }

      const hasStaleXml = /<\/?w:[a-z]+/i.test(matchedDoc.content || '');
      const isHugeFile = stat.size > 10 * 1024 * 1024;
      let textContent = (matchedDoc.content && matchedDoc.content.trim().length > 0 && !hasStaleXml)
        ? matchedDoc.content
        : (isHugeFile ? (matchedDoc.summary || '') : DocumentExtractor.extractContent(resolvedReq));
      const lines = (textContent || '')
        .split(/\r?\n+/)
        .map(l => l.trim())
        .filter(Boolean)
        .slice(0, 18);
      const estimatedPages = Math.max(1, Math.ceil((textContent || '').length / 1800));

      let imageDataUrl = null;
      if (!isHugeFile && (ext === '.docx' || ext === '.odt')) {
        try {
          const buf = fs.readFileSync(resolvedReq);
          const mediaEntries = DocumentExtractor.extractZipEntries(buf, (entryName) =>
            /^(word\/media|Pictures)\/.*\.(png|jpe?g|gif|webp)$/i.test(entryName)
          );
          const firstImg = mediaEntries.find(e => e.data && e.data.length > 0 && e.data.length <= 650 * 1024);
          if (firstImg) {
            const imgExt = path.extname(firstImg.name).toLowerCase();
            const mime = imgExt === '.png' ? 'image/png' : (imgExt === '.gif' ? 'image/gif' : 'image/jpeg');
            imageDataUrl = `data:${mime};base64,${firstImg.data.toString('base64')}`;
          }
        } catch {
          // Ignorar errores leyendo media embebida
        }
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        kind: ext === '.pdf' ? 'pdf' : 'document',
        name: path.basename(resolvedReq),
        extension: ext,
        size: stat.size,
        estimatedPages,
        rawUrl: ext === '.pdf' ? rawUrl : null,
        imageDataUrl,
        lines,
        fullTextPreview: (textContent || '').slice(0, 12000)
      }));
      return;
    }

    // 11b. Servir archivo indexado para previsualización embebida (PDF, imágenes, texto)
    if (pathname === '/api/file/raw' && req.method === 'GET') {
      const requestedPath = urlObj.searchParams.get('path') || '';
      if (!requestedPath) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Ruta requerida' }));
        return;
      }

      const resolvedReq = path.resolve(requestedPath);
      const matchedDoc = this.findCentralizedDocument({ filePath: resolvedReq });

      if (!matchedDoc || !fs.existsSync(resolvedReq) || !fs.statSync(resolvedReq).isFile()) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Archivo no encontrado en el índice' }));
        return;
      }

      const ext = path.extname(resolvedReq).toLowerCase();
      const rawMime = {
        '.pdf': 'application/pdf',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.webp': 'image/webp',
        '.bmp': 'image/bmp',
        '.svg': 'image/svg+xml',
        '.txt': 'text/plain; charset=utf-8',
        '.md': 'text/plain; charset=utf-8',
        '.csv': 'text/plain; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.html': 'text/html; charset=utf-8',
        '.htm': 'text/html; charset=utf-8',
        '.xml': 'text/xml; charset=utf-8'
      };
      res.writeHead(200, {
        'Content-Type': rawMime[ext] || 'application/octet-stream',
        'Content-Disposition': 'inline'
      });
      fs.createReadStream(resolvedReq).pipe(res);
      return;
    }

    // 11. Abrir Archivo en Windows
    if (pathname === '/api/file/open' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      try {
        SafeFileSystem.openFile(body.filePath);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, opened: body.filePath }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 12. Ver Archivo en Carpeta (Explorer)
    if (pathname === '/api/file/reveal' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      try {
        SafeFileSystem.revealInFolder(body.filePath);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, revealed: body.filePath }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 13. Historial de auditoría
    if (pathname === '/api/audit-log' && req.method === 'GET') {
      const auditLog = this.storage.readJson('audit_log.json', []);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(auditLog));
      return;
    }

    // 14. Revertir operación (Undo)
    if (pathname === '/api/audit-log/undo' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      try {
        const undoResult = this.safeFs.undoOperation(body.operationId);
        this.reindexAll();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(undoResult));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // 15. Exportar Respaldo (.zip comprimido) y CSV
    if (pathname === '/api/backup' && req.method === 'POST') {
      try {
        const backupInfo = this.storage.exportBackup({ workspaceDir: this.workspaceDir });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: true, backup: backupInfo }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    if (pathname === '/api/backup/download' && req.method === 'GET') {
      const fileParam = urlObj.searchParams.get('file') || this.storage.readJson('settings.json', {})?.lastBackup?.fileName || '';
      const safeFileName = path.basename(String(fileParam || ''));
      const backupsDir = path.join(this.storage.getDataDirPath(), 'backups');
      const fullZipPath = safeFileName ? path.join(backupsDir, safeFileName) : '';

      if (!safeFileName || !fs.existsSync(fullZipPath)) {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'Archivo de respaldo no encontrado.' }));
        return;
      }

      const zipBuf = fs.readFileSync(fullZipPath);
      res.writeHead(200, {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="${safeFileName}"`,
        'Content-Length': zipBuf.length
      });
      res.end(zipBuf);
      return;
    }

    if (pathname === '/api/backup/restore' && req.method === 'POST') {
      const body = await this.parseRequestBody(req);
      try {
        let zipInput = null;
        if (body?.base64) {
          zipInput = Buffer.from(String(body.base64), 'base64');
        } else if (body?.filePath && fs.existsSync(body.filePath)) {
          zipInput = path.resolve(body.filePath);
        }

        if (!zipInput) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Adjunta un archivo de respaldo .zip válido para restaurar.' }));
          return;
        }

        const restoreReport = this.storage.restoreBackup(zipInput, { workspaceDir: this.workspaceDir });
        const reindexStats = this.reindexAll({ skipSystem: true });

        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          ...restoreReport,
          ...reindexStats
        }));
      } catch (err) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: err.message }));
      }
      return;
    }

    if (pathname === '/api/export/csv' && req.method === 'GET') {
      const csv = this.storage.exportCsv();
      res.writeHead(200, {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="documentos_export.csv"'
      });
      res.end(csv);
      return;
    }

    // 16. Reindexar
    if (pathname === '/api/index/reindex' && req.method === 'POST') {
      const result = this.reindexAll({ syncSystem: this.isTestMode });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, ...result, indexingInProgress: this.indexingStatus.inProgress }));
      return;
    }

    if (pathname.startsWith('/api/')) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: `Ruta API no disponible en esta versión del servidor: ${pathname}` }));
      return;
    }

    // Servir Frontend compilado en dist/
    const distDir = path.join(rootDir, 'dist');
    let requestedFile = pathname === '/' ? 'index.html' : pathname.replace(/^\//, '');
    let safeFilePath = path.join(distDir, requestedFile);

    if (fs.existsSync(safeFilePath) && fs.statSync(safeFilePath).isFile()) {
      const ext = path.extname(safeFilePath);
      const mimeTypes = {
        '.html': 'text/html; charset=utf-8',
        '.js': 'application/javascript',
        '.css': 'text/css',
        '.json': 'application/json',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.svg': 'image/svg+xml'
      };
      res.writeHead(200, { 'Content-Type': mimeTypes[ext] || 'application/octet-stream' });
      fs.createReadStream(safeFilePath).pipe(res);
      return;
    }

    const indexHtml = path.join(distDir, 'index.html');
    if (fs.existsSync(indexHtml)) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      fs.createReadStream(indexHtml).pipe(res);
      return;
    }

    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end('<h3>Gestor Documental Activo</h3>');
  }

  parseRequestBody(req) {
    return new Promise((resolve) => {
      const chunks = [];
      req.on('data', chunk => chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)));
      req.on('end', () => {
        try {
          const body = Buffer.concat(chunks).toString('utf-8');
          resolve(body ? JSON.parse(body) : {});
        } catch {
          resolve({});
        }
      });
    });
  }

  static openWindowForUrl(url) {
    console.log(`Abriendo ventana de escritorio: ${url}...`);

    if (process.platform === 'win32') {
      const programFiles = process.env['ProgramFiles'] || 'C:\\Program Files';
      const programFilesX86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
      const localAppData = process.env.LOCALAPPDATA || '';
      const browserCandidates = [
        path.join(programFilesX86, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(programFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe'),
        path.join(programFiles, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        path.join(programFilesX86, 'Google', 'Chrome', 'Application', 'chrome.exe'),
        localAppData ? path.join(localAppData, 'Google', 'Chrome', 'Application', 'chrome.exe') : ''
      ].filter(Boolean);

      const foundBrowser = browserCandidates.find((p) => {
        try { return fs.existsSync(p); } catch { return false; }
      });

      if (foundBrowser) {
        try {
          const child = spawn(foundBrowser, [`--app=${url}`, '--window-size=1280,820'], {
            detached: true,
            stdio: 'ignore',
            windowsHide: false
          });
          child.unref();
          return child;
        } catch {
          // Continuar al navegador predeterminado
        }
      }

      return exec(`start "" "${url}"`);
    } else if (process.platform === 'darwin') {
      return exec(`open -a "Google Chrome" --args --app="${url}" || open "${url}"`);
    } else {
      return exec(`google-chrome --app="${url}" || xdg-open "${url}"`);
    }
  }

  static probeExistingInstance(port = 47891, timeoutMs = 700) {
    return new Promise((resolve) => {
      const req = http.get(`http://127.0.0.1:${port}/api/heartbeat`, (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          if (res.statusCode !== 200) {
            resolve({ running: false, sameBuild: false });
            return;
          }
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString('utf-8'));
            resolve({
              running: true,
              sameBuild: data?.buildSignature === SERVER_BUILD_SIGNATURE
            });
          } catch {
            resolve({ running: true, sameBuild: false });
          }
        });
      });
      req.setTimeout(timeoutMs, () => {
        req.destroy();
        resolve({ running: false, sameBuild: false });
      });
      req.on('error', () => resolve({ running: false, sameBuild: false }));
    });
  }

  static requestInstanceShutdown(port = 47891) {
    return new Promise((resolve) => {
      const req = http.request(
        { hostname: '127.0.0.1', port, path: '/api/shutdown', method: 'POST' },
        (res) => {
          res.resume();
          resolve(res.statusCode === 200);
        }
      );
      req.setTimeout(800, () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => resolve(false));
      req.end();
    });
  }

  startAutoShutdownMonitor() {
    if (process.env.APP_AUTO_SHUTDOWN !== '1') return;
    const startedAt = Date.now();
    // 15 minutos de inactividad real para evitar cierres por pestañas suspendidas en Edge/Chrome
    const IDLE_SHUTDOWN_MS = 15 * 60 * 1000;
    const NEVER_CONNECTED_MS = 5 * 60 * 1000;
    const timer = setInterval(() => {
      if (this.indexingStatus.inProgress || this.localSemanticEngine?._indexingPromise) {
        this.lastHeartbeat = Date.now();
        return;
      }
      const now = Date.now();
      const timedOutAfterUse = this.hasSeenHeartbeat && (now - this.lastHeartbeat > IDLE_SHUTDOWN_MS);
      const timedOutNeverConnected = !this.hasSeenHeartbeat && (now - startedAt > NEVER_CONNECTED_MS);
      if (timedOutAfterUse || timedOutNeverConnected) {
        clearInterval(timer);
        if (this.server) {
          this.server.close(() => process.exit(0));
        } else {
          process.exit(0);
        }
      }
    }, 30000);
    if (typeof timer.unref === 'function') {
      timer.unref();
    }
  }

  startAutoSyncMonitor() {
    if (this.isTestMode) return;

    // 1. Vigilar cambios en la carpeta de trabajo del agente en tiempo real (debounce 1.5s)
    let watchTimer = null;
    try {
      this._workspaceWatcher = fs.watch(this.workspaceDir, { recursive: process.platform === 'win32' || process.platform === 'darwin' }, () => {
        if (watchTimer) clearTimeout(watchTimer);
        watchTimer = setTimeout(() => {
          if (!this.indexingStatus.inProgress) {
            this.reindexAll({ skipSystem: true });
          }
        }, 1500);
        if (typeof watchTimer.unref === 'function') watchTimer.unref();
      });
      if (typeof this._workspaceWatcher.unref === 'function') {
        this._workspaceWatcher.unref();
      }
      this._workspaceWatcher.on('error', () => { });
    } catch {
      // Ignorar si el sistema de archivos no soporta fs.watch recursivo
    }

    // 2. Sincronización periódica ligera en segundo plano (cada 90s) para nuevos archivos del PC y vectores IA Local
    const syncTimer = setInterval(() => {
      if (this.indexingStatus.inProgress) return;
      try {
        this.reindexAll({ syncSystem: false });
      } catch {
        // Ignorar errores transitorios
      }
    }, 90000);
    if (typeof syncTimer.unref === 'function') {
      syncTimer.unref();
    }
    this._autoSyncTimer = syncTimer;
  }

  launchDesktopWindow() {
    const url = `http://127.0.0.1:${this.port}`;
    this.activeWindowProcess = DesktopAppCore.openWindowForUrl(url);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.on('unhandledRejection', (err) => {
    console.error('[Gestor Documental] Rechazo no controlado evitado:', err?.message || err);
  });
  process.on('uncaughtException', (err) => {
    console.error('[Gestor Documental] Excepción no controlada evitada:', err?.message || err);
  });

  const defaultPort = Number(process.env.APP_PORT || 47891);
  DesktopAppCore.probeExistingInstance(defaultPort).then(async (probe) => {
    if (probe.running && probe.sameBuild) {
      DesktopAppCore.openWindowForUrl(`http://127.0.0.1:${defaultPort}`);
      setTimeout(() => process.exit(0), 1200);
      return;
    }

    if (probe.running && !probe.sameBuild) {
      await DesktopAppCore.requestInstanceShutdown(defaultPort);
      await new Promise((r) => setTimeout(r, 600));
    }

    const app = new DesktopAppCore(defaultPort);
    app.startServer().then(() => {
      app.startAutoShutdownMonitor();
      app.startAutoSyncMonitor();
      app.launchDesktopWindow();
    });
  });
}
