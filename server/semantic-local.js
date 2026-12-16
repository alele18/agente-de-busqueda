import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const APP_ROOT_DIR = path.resolve(__dirname, '..');

const LOCAL_EMBEDDING_MODEL = 'Xenova/multilingual-e5-small';
const E5_NOISE_FLOOR = 0.785;
const E5_STRONG_CEIL = 0.895;

/**
 * Divide un texto en fragmentos superpuestos para indexación semántica local.
 */
function chunkTextForSemantics(text, maxChunkChars = 720, overlapChars = 100, maxChunks = 8) {
  const clean = (text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return [];

  const chunks = [];
  let offset = 0;
  while (offset < clean.length && chunks.length < maxChunks) {
    let end = Math.min(clean.length, offset + maxChunkChars);
    if (end < clean.length) {
      const lastBreak = Math.max(
        clean.lastIndexOf('\n', end),
        clean.lastIndexOf('. ', end),
        clean.lastIndexOf(' ', end)
      );
      if (lastBreak > offset + Math.floor(maxChunkChars * 0.5)) {
        end = lastBreak + 1;
      }
    }

    const slice = clean.slice(offset, end).trim();
    if (slice.length > 0) {
      const approxPage = Math.max(1, Math.floor(offset / 1800) + 1);
      chunks.push({ page: approxPage, text: slice });
    }

    if (end >= clean.length) break;
    offset = Math.max(offset + 1, end - overlapChars);
  }
  return chunks;
}

export function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length === 0 || vecA.length !== vecB.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    const a = vecA[i];
    const b = vecB[i];
    dot += a * b;
    normA += a * a;
    normB += b * b;
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Calibra la similitud coseno de multilingual-e5-small (típicamente 0.74–0.90) a un puntaje útil 0..1.
 */
export function calibrateE5Similarity(rawSim, floor = E5_NOISE_FLOOR, ceil = E5_STRONG_CEIL) {
  if (rawSim <= floor) return 0;
  return Math.min(1, Number(((rawSim - floor) / (ceil - floor)).toFixed(4)));
}

export class LocalSemanticEngine {
  constructor(storage = null, options = {}) {
    this.storage = storage;
    this.modelId = options.modelId || LOCAL_EMBEDDING_MODEL;
    this.cacheDir = options.cacheDir || (storage ? path.join(storage.getDataDirPath(), 'models') : path.resolve('.data/models'));
    this.customEmbedder = options.customEmbedder || null;
    this.noiseFloor = options.noiseFloor ?? E5_NOISE_FLOOR;
    this.strongCeil = options.strongCeil ?? E5_STRONG_CEIL;

    this._pipeline = null;
    this._loadingPromise = null;
    this._indexingPromise = null;
    this._memoryStore = null;
    this._lastError = null;
    this._downloading = false;
  }

  hasModelInDir(dirPath) {
    if (!dirPath) return false;
    const parts = this.modelId.split('/');
    const onnxPath = path.join(dirPath, ...parts, 'onnx', 'model_quantized.onnx');
    const tokPath = path.join(dirPath, ...parts, 'tokenizer.json');
    return fs.existsSync(onnxPath) && fs.existsSync(tokPath);
  }

  resolveActiveCacheDir() {
    if (this.hasModelInDir(this.cacheDir)) {
      return this.cacheDir;
    }
    const candidates = [
      process.env.APP_BUNDLED_MODELS_DIR,
      path.join(APP_ROOT_DIR, 'models')
    ].filter(Boolean);
    for (const dir of candidates) {
      if (this.hasModelInDir(dir)) {
        return dir;
      }
    }
    return this.cacheDir;
  }

  isModelCachedOnDisk() {
    if (this.customEmbedder) return true;
    const activeDir = this.resolveActiveCacheDir();
    return this.hasModelInDir(activeDir);
  }

  getStatus() {
    const vectorStore = this.storage ? this.storage.readJson('semantic_vectors.json', { docs: {} }) : { docs: {} };
    const vectorCount = vectorStore?.docs ? Object.keys(vectorStore.docs).length : 0;
    return {
      modelId: this.modelId,
      ready: Boolean(this._pipeline || this.customEmbedder),
      cachedOnDisk: this.isModelCachedOnDisk(),
      loading: Boolean(this._loadingPromise),
      downloading: this._downloading,
      indexing: Boolean(this._indexingPromise),
      vectorDocsCount: vectorCount,
      cacheDir: this.cacheDir,
      error: this._lastError
    };
  }

  async ensurePipeline({ allowDownload = false } = {}) {
    if (this.customEmbedder) return this.customEmbedder;
    if (this._pipeline) return this._pipeline;

    const cached = this.isModelCachedOnDisk();
    if (!cached && !allowDownload) {
      return null;
    }

    if (this._loadingPromise) {
      return await this._loadingPromise;
    }

    this._loadingPromise = (async () => {
      try {
        this._lastError = null;
        const activeCacheDir = this.resolveActiveCacheDir();
        if (!cached) {
          this._downloading = true;
          if (!fs.existsSync(this.cacheDir)) {
            fs.mkdirSync(this.cacheDir, { recursive: true });
          }
        }

        const { pipeline, env } = await import('@xenova/transformers');
        env.cacheDir = cached ? activeCacheDir : this.cacheDir;
        env.allowLocalModels = true;
        if (env.backends?.onnx?.wasm) {
          env.backends.onnx.wasm.numThreads = 1;
          env.backends.onnx.wasm.proxy = false;
        }

        const extractor = await pipeline('feature-extraction', this.modelId, {
          quantized: true,
          local_files_only: cached
        });

        this._pipeline = async (text) => {
          const out = await extractor(text, { pooling: 'mean', normalize: true });
          return Array.from(out.data);
        };
        return this._pipeline;
      } catch (err) {
        this._lastError = err.message;
        return null;
      } finally {
        this._downloading = false;
        this._loadingPromise = null;
      }
    })();

    return await this._loadingPromise;
  }

  async prepareModelAndIndex(docs = []) {
    const embed = await this.ensurePipeline({ allowDownload: true });
    if (!embed) {
      return { success: false, error: this._lastError || 'No se pudo cargar el modelo local.' };
    }
    const indexed = await this.ensureDocumentsIndexed(docs, { allowDownload: true, maxNewDocs: 120 });
    return { success: true, ...indexed, status: this.getStatus() };
  }

  readVectorStore() {
    if (this._memoryStore && this._memoryStore.modelId === this.modelId) {
      return this._memoryStore;
    }
    if (!this.storage) {
      this._memoryStore = { modelId: this.modelId, docs: {} };
      return this._memoryStore;
    }
    const store = this.storage.readJson('semantic_vectors.json', { modelId: this.modelId, docs: {} });
    if (!store || typeof store !== 'object' || store.modelId !== this.modelId || !store.docs) {
      this._memoryStore = { modelId: this.modelId, docs: {} };
    } else {
      this._memoryStore = store;
    }
    return this._memoryStore;
  }

  writeVectorStore(store) {
    this._memoryStore = store;
    if (this.storage) {
      const fullPath = this.storage.getFilePath('semantic_vectors.json');
      fs.writeFileSync(fullPath, JSON.stringify(store), 'utf-8');
    }
  }

  async ensureDocumentsIndexed(docs = [], { allowDownload = false, maxNewDocs = 30 } = {}) {
    const embed = await this.ensurePipeline({ allowDownload });
    if (!embed) {
      return { indexedNew: 0, totalVectorDocs: 0, modelReady: false };
    }

    if (this._indexingPromise) {
      return await this._indexingPromise;
    }

    this._indexingPromise = (async () => {
      const store = this.readVectorStore();
      let dirty = false;
      let indexedNew = 0;

      // Limpiar documentos eliminados cuando tenemos el catálogo completo
      const validIds = new Set(docs.map(d => d.id));
      for (const existingId of Object.keys(store.docs)) {
        if (!validIds.has(existingId)) {
          delete store.docs[existingId];
          dirty = true;
        }
      }

      // Priorizar documentos organizados en carpetas de la app e Inbox antes que archivos masivos del PC
      const orderedDocs = [...docs].sort((a, b) => {
        const rankA = a.isSystem ? 2 : (a.inInbox ? 1 : 0);
        const rankB = b.isSystem ? 2 : (b.inInbox ? 1 : 0);
        return rankA - rankB;
      });

      for (const doc of orderedDocs) {
        if (indexedNew >= maxNewDocs) break;
        const current = store.docs[doc.id];
        if (current && current.hash === doc.hash && Array.isArray(current.chunks) && current.chunks.length > 0) {
          continue;
        }

        const rawText = doc.content && doc.content.trim().length > 0
          ? doc.content
          : (doc.summary || doc.originalName || '');
        let chunks = chunkTextForSemantics(rawText);
        if (chunks.length === 0) {
          chunks = [{ page: 1, text: `${doc.originalName || ''} ${doc.folder || ''} ${doc.parentFolder || ''}`.trim() }];
        }

        // Enriquecer el primer fragmento con contexto de nombre y carpeta
        const folderDesc = [doc.folder, doc.parentFolder].filter(Boolean).join(' / ') || 'General';
        const headerPrefix = `Documento: ${doc.originalName || ''}. Carpeta: ${folderDesc}. `;
        const embeddedChunks = [];
        for (let i = 0; i < chunks.length; i++) {
          const chunk = chunks[i];
          const passageText = i === 0 ? `${headerPrefix}${chunk.text}` : chunk.text;
          const vec = await embed(`passage: ${passageText}`);
          if (Array.isArray(vec) && vec.length > 0) {
            embeddedChunks.push({
              page: chunk.page,
              text: chunk.text.slice(0, 320),
              vec
            });
          }
          // Ceder el event loop entre fragmentos para no bloquear apertura de archivos ni resúmenes
          if (!this.customEmbedder) {
            await new Promise((resolve) => setImmediate(resolve));
          }
        }

        if (embeddedChunks.length > 0) {
          store.docs[doc.id] = {
            hash: doc.hash,
            originalName: doc.originalName,
            folder: doc.folder,
            chunks: embeddedChunks
          };
          dirty = true;
          indexedNew++;
          if (indexedNew % 10 === 0) {
            this.writeVectorStore(store);
          }
        }
      }

      if (dirty) {
        this.writeVectorStore(store);
      }

      return {
        indexedNew,
        totalVectorDocs: Object.keys(store.docs).length,
        modelReady: true
      };
    })().finally(() => {
      this._indexingPromise = null;
    });

    return await this._indexingPromise;
  }

  /**
   * Busca semánticamente usando embeddings locales (multilingual-e5-small).
   */
  async search(query, docs = [], topK = 25, options = {}) {
    const cleanQuery = (query || '').trim();
    if (!cleanQuery || !docs || docs.length === 0) return [];

    const { folder = 'all', includeInbox = true, extensions = null, allowDownload = false } = options || {};
    const extFilterSet = Array.isArray(extensions) && extensions.length > 0
      ? new Set(extensions.map(e => e.toLowerCase()))
      : null;

    const filteredDocs = docs.filter((doc) => {
      if (!includeInbox && doc.inInbox) return false;
      if (extFilterSet) {
        const nameExt = doc.originalName && doc.originalName.includes('.')
          ? '.' + doc.originalName.split('.').pop().toLowerCase()
          : '';
        const docExt = (doc.extension || nameExt || '').toLowerCase();
        if (!extFilterSet.has(docExt)) return false;
      }
      if (folder && folder !== 'all') {
        if (folder === '__INBOX__') return Boolean(doc.inInbox);
        if (folder === '__SYSTEM__') return Boolean(doc.isSystem);
        return doc.folder === folder && !doc.isSystem;
      }
      return true;
    });

    if (filteredDocs.length === 0) return [];

    // En tests unitarios (customEmbedder) indexamos inline; en producción NUNCA bloqueamos la búsqueda
    if (this.customEmbedder) {
      const embed = await this.ensurePipeline({ allowDownload });
      if (!embed) return [];
      await this.ensureDocumentsIndexed(filteredDocs, { allowDownload, maxNewDocs: 100 });
    } else {
      const store = this.readVectorStore();
      let hasAnyVector = false;
      let missingCount = 0;
      for (const doc of filteredDocs) {
        const entry = store.docs[doc.id];
        if (entry && Array.isArray(entry.chunks) && entry.chunks.length > 0) {
          hasAnyVector = true;
        } else {
          missingCount++;
        }
      }

      if (missingCount > 0 && this.isModelCachedOnDisk() && !this._indexingPromise) {
        // Indexar documentos faltantes en segundo plano SIN bloquear la búsqueda actual
        setImmediate(() => {
          this.ensureDocumentsIndexed(filteredDocs, { allowDownload: false, maxNewDocs: 20 }).catch(() => { });
        });
      }

      if (!hasAnyVector) {
        return [];
      }
    }

    const embed = await this.ensurePipeline({ allowDownload });
    if (!embed) return [];

    const queryVec = await embed(`query: ${cleanQuery}`);
    if (!Array.isArray(queryVec) || queryVec.length === 0) return [];

    const store = this.readVectorStore();
    const results = [];

    for (const doc of filteredDocs) {
      const entry = store.docs[doc.id];
      if (!entry || !Array.isArray(entry.chunks) || entry.chunks.length === 0) continue;

      let bestRaw = -1;
      let bestChunk = entry.chunks[0];
      for (const ch of entry.chunks) {
        const sim = cosineSimilarity(queryVec, ch.vec);
        if (sim > bestRaw) {
          bestRaw = sim;
          bestChunk = ch;
        }
      }

      const calibrated = this.customEmbedder
        ? Math.max(0, Math.min(1, Number(bestRaw.toFixed(4))))
        : calibrateE5Similarity(bestRaw, this.noiseFloor, this.strongCeil);

      const minCalibrated = this.customEmbedder ? 0.12 : 0.52;
      if (calibrated > minCalibrated) {
        results.push({
          document: doc,
          score: calibrated,
          rawSimilarity: Number(bestRaw.toFixed(4)),
          bestSnippet: {
            snippet: bestChunk.text,
            page: bestChunk.page || 1,
            matchCount: 1
          }
        });
      }
    }

    results.sort((a, b) => b.score - a.score);
    return results.slice(0, topK);
  }
}
