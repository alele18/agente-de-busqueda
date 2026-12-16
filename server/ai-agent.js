import path from 'path';
import { HybridSearchEngine } from './search-engine.js';

export class AiAgentAssistant {
  /**
   * Procesa consultas en lenguaje natural con citas fundamentadas sobre documentos reales.
   */
  static processNaturalLanguageQuery(query, searchEngine, allDocuments = [], options = {}) {
    const cleanQuery = (query || '').trim();
    const { folder = 'all', includeInbox = true } = options || {};

    const filteredAllDocs = allDocuments.filter(d => {
      if (!includeInbox && d.inInbox) return false;
      if (folder && folder !== 'all') {
        if (folder === '__INBOX__') return Boolean(d.inInbox);
        if (folder === '__SYSTEM__') return Boolean(d.isSystem);
        return d.folder === folder && !d.isSystem;
      }
      return true;
    });

    if (!cleanQuery) {
      return {
        query: '',
        synthesis: 'Por favor ingresa una pregunta o término de búsqueda para consultar tus documentos.',
        citations: [],
        totalFound: 0
      };
    }

    const lowerQuery = cleanQuery.toLowerCase();

    // Intención de conteo o resumen
    if (lowerQuery.includes('cuántos documentos') || lowerQuery.includes('cuantos documentos') || lowerQuery.includes('resumen general')) {
      const totalDocs = filteredAllDocs.length;
      const foldersCount = {};
      filteredAllDocs.forEach(d => {
        const folderName = d.inInbox
          ? 'Bandeja de Entrada (Inbox)'
          : (d.isSystem ? `PC: ${d.folder}` : (d.folder || 'Sin clasificar'));
        foldersCount[folderName] = (foldersCount[folderName] || 0) + 1;
      });

      const folderSummary = Object.keys(foldersCount).length > 0
        ? Object.entries(foldersCount).map(([f, count]) => `• **${f}**: ${count} archivo(s)`).join('\n')
        : 'Aún no tienes documentos registrados.';

      return {
        query: cleanQuery,
        synthesis: `Actualmente dispones de **${totalDocs} documento(s)** registrados en el índice centralizado:\n\n${folderSummary}`,
        citations: filteredAllDocs.slice(0, 12).map(d => ({
          documentId: d.id,
          name: d.originalName,
          localPath: d.path,
          folder: d.inInbox ? 'Bandeja de Entrada' : (d.folder || 'Sin carpeta'),
          inInbox: Boolean(d.inInbox),
          isSystem: Boolean(d.isSystem),
          extension: d.extension || path.extname(d.originalName || '').toLowerCase(),
          size: d.size || 0,
          estimatedPages: Math.max(1, Math.ceil(((d.content || '').length) / 1800)),
          previewExcerpt: (d.content || d.summary || '').replace(/\s+/g, ' ').trim().slice(0, 380),
          page: 1,
          snippet: d.summary || 'Documento disponible en el sistema.',
          confidence: null,
          actions: { openFile: true, revealFolder: true }
        })),
        totalFound: totalDocs
      };
    }

    // Búsqueda Centralizada Híbrida (BM25 + Vector Semántico + Coincidencia Exacta/Especial)
    const searchResults = searchEngine.search(cleanQuery, 50, 0.5, { folder, includeInbox });

    if (searchResults.length === 0) {
      return {
        query: cleanQuery,
        synthesis: `No se encontraron archivos que coincidan con **"${cleanQuery}"**${folder !== 'all' ? ` en el ámbito seleccionado` : ''}.`,
        citations: [],
        totalFound: 0
      };
    }

    // Citas obligatorias estructuradas
    const citations = searchResults.map(res => {
      const doc = res.document;
      return {
        documentId: doc.id,
        name: doc.originalName,
        normalizedName: doc.normalizedName || doc.originalName,
        localPath: doc.path,
        folder: doc.inInbox ? 'Bandeja de Entrada' : (doc.folder || 'Sin carpeta'),
        inInbox: Boolean(doc.inInbox),
        isSystem: Boolean(doc.isSystem),
        extension: doc.extension || path.extname(doc.originalName || '').toLowerCase(),
        size: doc.size || 0,
        estimatedPages: Math.max(1, Math.ceil(((doc.content || '').length) / 1800)),
        previewExcerpt: (doc.content || doc.summary || '').replace(/\s+/g, ' ').trim().slice(0, 380),
        page: res.bestSnippet.page,
        snippet: res.bestSnippet.snippet,
        confidence: Number((res.score * 100).toFixed(1)),
        actions: { openFile: true, revealFolder: true }
      };
    });

    const topDoc = citations[0];
    let synthesis = '';

    if (citations.length === 1) {
      synthesis = `He localizado el documento **${topDoc.name}** en *${topDoc.folder}*.\n\n` +
        `En su contenido (pág./secc. ${topDoc.page}), se destaca:\n` +
        `> "${topDoc.snippet}"\n\n` +
        `Puedes abrir directamente este archivo en tu equipo o ver su carpeta contenedora mediante las acciones al pie.`;
    } else {
      const mainSnippets = citations
        .slice(0, 3)
        .map(c => `• **${c.name}** (${c.folder}, pág. ${c.page}): "${c.snippet}"`)
        .join('\n\n');

      synthesis = `Se han identificado **${citations.length} fuentes documentales** en el índice centralizado:\n\n` +
        `${mainSnippets}\n\n` +
        `La fuente con mayor coincidencia es **${topDoc.name}** (Confianza: ${topDoc.confidence}%).`;
    }

    return {
      query: cleanQuery,
      synthesis,
      citations,
      totalFound: citations.length
    };
  }

  /**
   * Detecta si la consulta hace referencia a una carpeta específica (de la app o del PC)
   * para devolver directamente los archivos de esa carpeta o acotar la búsqueda dentro de ella.
   */
  static detectFolderIntent(rawQuery = '', allDocuments = [], knownFolders = []) {
    const clean = (rawQuery || '').trim();
    if (!clean) return null;

    const normQuery = HybridSearchEngine.normalizeText(clean).replace(/\s+/g, ' ').trim();

    const folderDisplayByNorm = new Map();
    const seenRawFolderNames = new Set();
    const registerFolder = (name) => {
      if (!name || seenRawFolderNames.has(name)) return;
      seenRawFolderNames.add(name);
      const trimmed = String(name).trim();
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();
      if (lower === 'bandeja de entrada' || lower === 'sin carpeta' || lower === 'sin clasificar' || lower === 'general') {
        return;
      }
      const norm = HybridSearchEngine.normalizeText(trimmed).replace(/\s+/g, ' ').trim();
      if (norm.length >= 2 && !folderDisplayByNorm.has(norm)) {
        folderDisplayByNorm.set(norm, trimmed);
      }
    };

    for (const f of (knownFolders || [])) registerFolder(f);
    for (const d of (allDocuments || [])) {
      if (!d.inInbox) {
        registerFolder(d.folder);
        registerFolder(d.parentFolder);
        if (d.subfolder) {
          for (const seg of String(d.subfolder).split(/[/\\]+/)) {
            registerFolder(seg);
          }
        }
      }
    }

    if (folderDisplayByNorm.size === 0) return null;

    const sortedNorms = Array.from(folderDisplayByNorm.keys()).sort((a, b) => b.length - a.length);
    const hasExplicitFolderCue = /\b(carpeta|carpetas|folder|folders|directorio)\b/i.test(normQuery);

    let matchedNorm = null;
    for (const fn of sortedNorms) {
      const esc = fn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const boundaryRe = new RegExp(`(?:^|\\s|[¿¡"'(/\\\\])${esc}(?=$|\\s|[?!.,"')/\\\\])`, 'i');
      if (!boundaryRe.test(normQuery)) continue;

      if (fn === normQuery || fn.includes(' ') || hasExplicitFolderCue || fn.length >= 5) {
        matchedNorm = fn;
        break;
      }
    }

    // También soportar "carpeta <nombre>" cuando el nombre en disco no incluye la palabra "carpeta" (ej. "carpeta Alejandra")
    if (!matchedNorm && hasExplicitFolderCue) {
      for (const fn of sortedNorms) {
        const esc = fn.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const cueRe = new RegExp(`\\b(?:carpeta|folder|directorio)\\s+(?:llamada\\s+|de\\s+)?${esc}(?=$|\\s|[?!.,"')/\\\\])`, 'i');
        if (cueRe.test(normQuery)) {
          matchedNorm = fn;
          break;
        }
      }
    }

    if (!matchedNorm) return null;

    const escMatched = matchedNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    let remaining = normQuery
      .replace(new RegExp(`\\b(?:en\\s+la\\s+|de\\s+la\\s+|a\\s+la\\s+|en\\s+|de\\s+)?(?:carpeta|folder|directorio)\\s+(?:llamada\\s+)?${escMatched}\\b`, 'gi'), ' ')
      .replace(new RegExp(`(?:^|\\s)${escMatched}(?=$|\\s)`, 'gi'), ' ')
      .replace(/\b(en\s+la|de\s+la|en|de|la|el|los|las|un|una|busca|buscar|busco|muestrame|traeme|dame|encuentra|encuentrame|abre|abrir|ver|mostrar|que\s+hay|archivos|archivo|documentos|documento|carpeta|carpetas|folder|tengo|sobre|acerca)\b/gi, ' ')
      .replace(/[¿¡?!.,"'()]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

    const wantsFilesList = /\b(archivos?|documentos?|ficheros?|que\s+hay|que\s+contiene|que\s+tiene|contenido|lista|listado|muestrame\s+los|ver\s+los)\b/i.test(normQuery);

    const remainingTokens = HybridSearchEngine.tokenize(remaining);
    return {
      normName: matchedNorm,
      displayName: folderDisplayByNorm.get(matchedNorm),
      remainingQuery: remaining,
      hasTopicTerms: remainingTokens.length > 0,
      wantsFilesList
    };
  }

  static getMatchedFolderPath(doc, targetNorm, knownFolderPaths = {}) {
    const norm = (val) => HybridSearchEngine.normalizeText(val || '').replace(/\s+/g, ' ').trim();
    if (!doc.isSystem && doc.folder && knownFolderPaths[doc.folder] && norm(doc.folder) === targetNorm) {
      return knownFolderPaths[doc.folder];
    }
    if (doc.path) {
      let current = path.dirname(String(doc.path));
      while (current && current !== path.dirname(current)) {
        if (norm(path.basename(current)) === targetNorm) {
          return current;
        }
        current = path.dirname(current);
      }
      return path.dirname(String(doc.path));
    }
    return knownFolderPaths[doc.folder] || doc.folder || '';
  }

  static buildFolderResults(targetNorm, displayName, matchingDocs = [], knownFolders = [], knownFolderPaths = {}) {
    const norm = (val) => HybridSearchEngine.normalizeText(val || '').replace(/\s+/g, ' ').trim();
    const groups = new Map();

    // Registrar primero carpetas reales de la app aunque estén vacías
    for (const fName of (knownFolders || [])) {
      if (norm(fName) !== targetNorm) continue;
      const fPath = knownFolderPaths[fName] || fName;
      const key = process.platform === 'win32' ? path.resolve(fPath).toLowerCase() : path.resolve(fPath);
      groups.set(key, {
        id: `folder_${groups.size + 1}`,
        name: fName,
        path: fPath,
        isSystem: false,
        docs: []
      });
    }

    for (const doc of matchingDocs) {
      const fPath = AiAgentAssistant.getMatchedFolderPath(doc, targetNorm, knownFolderPaths);
      const key = fPath
        ? (process.platform === 'win32' ? path.resolve(fPath).toLowerCase() : path.resolve(fPath))
        : `${doc.isSystem ? 'sys' : 'app'}_${norm(doc.parentFolder || doc.folder || displayName)}`;
      if (!groups.has(key)) {
        groups.set(key, {
          id: `folder_${groups.size + 1}`,
          name: fPath ? path.basename(fPath) : (doc.parentFolder || doc.folder || displayName),
          path: fPath,
          isSystem: Boolean(doc.isSystem),
          docs: []
        });
      }
      groups.get(key).docs.push(doc);
    }

    const results = Array.from(groups.values()).map((grp) => {
      const sortedDocs = [...grp.docs].sort((a, b) =>
        String(a.originalName || '').localeCompare(String(b.originalName || ''))
      );
      const files = sortedDocs.slice(0, 50).map(doc => ({
        documentId: doc.id,
        name: doc.originalName,
        normalizedName: doc.normalizedName || doc.originalName,
        localPath: doc.path,
        folder: doc.isSystem ? `${doc.parentFolder || doc.folder}` : (doc.folder || grp.name),
        inInbox: false,
        isSystem: Boolean(doc.isSystem),
        extension: doc.extension || path.extname(doc.originalName || '').toLowerCase(),
        size: doc.size || 0,
        estimatedPages: Math.max(1, Math.ceil(((doc.content || '').length) / 1800)),
        previewExcerpt: (doc.content || doc.summary || '').replace(/\s+/g, ' ').trim().slice(0, 380),
        page: 1,
        snippet: doc.summary || (doc.content || '').slice(0, 220) || 'Documento dentro de la carpeta.',
        matchReason: `Dentro de "${grp.name}"`,
        confidence: 100,
        actions: { openFile: true, revealFolder: true }
      }));

      return {
        id: grp.id,
        name: grp.name,
        path: grp.path,
        isSystem: grp.isSystem,
        fileCount: sortedDocs.length,
        files
      };
    });

    results.sort((a, b) => (a.isSystem ? 1 : 0) - (b.isSystem ? 1 : 0) || b.fileCount - a.fileCount);
    return results;
  }

  static docMatchesFolderNorm(doc, targetNorm) {
    if (!doc || !targetNorm || doc.inInbox) return false;
    const norm = (val) => HybridSearchEngine.normalizeText(val || '').replace(/\s+/g, ' ').trim();
    if (norm(doc.folder) === targetNorm || norm(doc.parentFolder) === targetNorm) return true;
    if (doc.subfolder) {
      const subParts = String(doc.subfolder).split(/[/\\]+/).map(norm).filter(Boolean);
      if (subParts.includes(targetNorm)) return true;
    }
    if (doc.path) {
      const dirParts = path.dirname(String(doc.path)).split(/[/\\]+/).map(norm).filter(Boolean);
      if (dirParts.includes(targetNorm)) return true;
    }
    return false;
  }

  /**
   * Detecta si la consulta especifica un formato/extensión (Word, PDF, Excel, etc.)
   * y limpia las palabras de formato/relleno conversacional para mejorar la búsqueda temática.
   */
  static detectFormatIntent(rawQuery = '') {
    const clean = (rawQuery || '').trim();
    if (!clean) return { detectedFormat: null, topicQuery: '' };

    const normalized = HybridSearchEngine.normalizeText(clean);

    const formats = [
      {
        key: 'word',
        label: 'Word (.doc, .docx)',
        extensions: ['.doc', '.docx', '.odt', '.rtf'],
        regex: /\b(word|docx?|odt|rtf)\b/i
      },
      {
        key: 'pdf',
        label: 'PDF (.pdf)',
        extensions: ['.pdf'],
        regex: /\bpdf\b/i
      },
      {
        key: 'excel',
        label: 'Excel (.xls, .xlsx, .csv)',
        extensions: ['.xls', '.xlsx', '.csv', '.ods'],
        regex: /\b(excel|xlsx?|csv|ods|planilla)\b/i
      },
      {
        key: 'powerpoint',
        label: 'PowerPoint (.ppt, .pptx)',
        extensions: ['.ppt', '.pptx', '.odp'],
        regex: /\b(powerpoint|pptx?|odp|diapositivas)\b/i
      },
      {
        key: 'text',
        label: 'Texto / Markdown (.txt, .md)',
        extensions: ['.txt', '.md', '.markdown'],
        regex: /\b(txt|markdown)\b/i
      },
      {
        key: 'image',
        label: 'Imágenes (.png, .jpg)',
        extensions: ['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.svg'],
        regex: /\b(imagenes|imagen|fotos|foto|png|jpe?g)\b/i
      }
    ];

    let detectedFormat = null;
    for (const fmt of formats) {
      if (fmt.regex.test(normalized)) {
        detectedFormat = {
          key: fmt.key,
          label: fmt.label,
          extensions: fmt.extensions
        };
        break;
      }
    }

    // Remover menciones del formato y muletillas de la consulta temática para no contaminar BM25/E5
    let topicQuery = clean;
    if (detectedFormat) {
      topicQuery = topicQuery
        .replace(/\b(en\s+formato\s+|de\s+tipo\s+|archivo\s+de\s+|archivo\s+|documento\s+de\s+|documento\s+|en\s+)?(word|docx?|odt|rtf|pdf|excel|xlsx?|csv|ods|powerpoint|pptx?|odp|txt|markdown|imagenes|imagen|fotos|foto|png|jpe?g)\b/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    }

    return {
      detectedFormat,
      topicQuery: topicQuery || clean
    };
  }

  /**
   * Combina resultados léxicos locales (BM25/literal) con embeddings neuronales locales (E5).
   */
  static mergeLocalResults(lexicalResults = [], semanticResults = []) {
    const byKey = new Map();

    for (const res of lexicalResults) {
      const doc = res.document;
      if (!doc) continue;
      const key = doc.id || doc.path;
      byKey.set(key, {
        document: doc,
        lexScore: res.score || 0,
        semScore: 0,
        score: res.score || 0,
        matchedTermsRatio: res.matchedTermsRatio ?? 1,
        metaMatch: Boolean(res.metaMatch),
        bestSnippet: res.bestSnippet,
        matchSource: 'lexical-local'
      });
    }

    for (const sem of semanticResults) {
      const doc = sem.document;
      if (!doc) continue;
      const key = doc.id || doc.path;
      const existing = byKey.get(key);
      if (existing) {
        existing.semScore = sem.score || 0;
        existing.score = Math.min(
          1,
          Number((Math.max(existing.lexScore, existing.semScore) + 0.15 * Math.min(existing.lexScore, existing.semScore)).toFixed(4))
        );
        if (!existing.bestSnippet || (existing.bestSnippet.matchCount || 0) === 0) {
          existing.bestSnippet = sem.bestSnippet;
        }
        existing.matchSource = 'lexical+semantic';
      } else {
        byKey.set(key, {
          document: doc,
          lexScore: 0,
          semScore: sem.score || 0,
          score: sem.score || 0,
          matchedTermsRatio: 0,
          bestSnippet: sem.bestSnippet,
          matchSource: 'semantic-local'
        });
      }
    }

    const merged = Array.from(byKey.values());
    merged.sort((a, b) => b.score - a.score);
    return merged.slice(0, 50);
  }

  /**
   * Determina si el motor local no obtuvo resultados suficientes y debe escalar a Gemini API.
   */
  static evaluateGeminiEscalation(mergedLocal = [], localMinConfidence = 0.42, queryMeta = {}) {
    if (!mergedLocal || mergedLocal.length === 0) {
      return { shouldEscalate: true, reason: 'no_local_results' };
    }
    const top = mergedLocal[0];
    if ((top.semScore || 0) >= 0.45) {
      return { shouldEscalate: false, reason: 'local_sufficient' };
    }
    if ((top.score || 0) < localMinConfidence) {
      return { shouldEscalate: true, reason: 'low_local_confidence' };
    }
    if (typeof top.matchedTermsRatio === 'number' && top.matchedTermsRatio < 0.5) {
      return { shouldEscalate: true, reason: 'low_local_confidence' };
    }
    if ((queryMeta.meaningfulTermsCount || 0) >= 4 && (top.semScore || 0) === 0 && (top.matchedTermsRatio || 0) < 0.75 && !top.metaMatch) {
      return { shouldEscalate: true, reason: 'descriptive_query_needs_semantic' };
    }
    return { shouldEscalate: false, reason: 'local_sufficient' };
  }

  /**
   * Búsqueda inteligente híbrida por capas:
   * 1) Detecta intención de carpeta específica (ej. "Carpeta prueba") y formato solicitado (ej. Word, PDF, Excel).
   * 2) Prioridad 100% local (BM25 + modelo semántico local multilingual-e5-small).
   * 3) Solo si el modelo local no trae resultados suficientes, escala automáticamente a Gemini API.
   */
  static async processNaturalLanguageQueryAsync(query, searchEngine, allDocuments = [], options = {}) {
    const cleanQuery = (query || '').trim();
    const {
      folder = 'all',
      includeInbox = true,
      formatFilter = 'auto', // 'auto' | 'only_detected' | 'all_formats'
      knownFolders = [],
      knownFolderPaths = {},
      localSemanticEngine = null,
      localSemanticEnabled = true,
      allowLocalModelDownload = false,
      geminiClient = null,
      geminiApiKey = '',
      geminiFallbackEnabled = true,
      geminiModel = 'gemini-4-hydrogen',
      storage = null,
      localMinConfidence = 0.42
    } = options || {};

    const filteredAllDocs = allDocuments.filter(d => {
      if (!includeInbox && d.inInbox) return false;
      if (folder && folder !== 'all') {
        if (folder === '__INBOX__') return Boolean(d.inInbox);
        if (folder === '__SYSTEM__') return Boolean(d.isSystem);
        return d.folder === folder && !d.isSystem;
      }
      return true;
    });

    const lowerQuery = cleanQuery.toLowerCase();
    const normLowerQuery = HybridSearchEngine.normalizeText(cleanQuery);
    const isScopedFolderOverview = folder && folder !== 'all' &&
      /\b(que\s+informacion|que\s+hay|que\s+archivos|que\s+documentos|ver\s+documentos|ver\s+archivos|listar|contenido\s+de\s+la\s+carpeta)\b/i.test(normLowerQuery);

    const zeroTokenUsage = {
      inputTokens: 0,
      outputTokens: 0,
      thoughtTokens: 0,
      cachedTokens: 0,
      totalTokens: 0,
      contextWindowTokens: 0,
      embeddedDocsCount: 0
    };

    if (!cleanQuery || isScopedFolderOverview || lowerQuery.includes('cuántos documentos') || lowerQuery.includes('cuantos documentos') || lowerQuery.includes('resumen general')) {
      const base = AiAgentAssistant.processNaturalLanguageQuery(
        isScopedFolderOverview ? 'cuantos documentos' : cleanQuery,
        searchEngine,
        allDocuments,
        { folder, includeInbox }
      );
      return {
        ...base,
        query: cleanQuery,
        usedGemini: false,
        engineUsed: cleanQuery ? 'local-inventory' : 'local',
        tokenUsage: zeroTokenUsage
      };
    }

    const { detectedFormat, topicQuery } = AiAgentAssistant.detectFormatIntent(cleanQuery);
    const useOnlyDetectedFormat = Boolean(detectedFormat && formatFilter !== 'all_formats');
    const activeExtensions = useOnlyDetectedFormat ? detectedFormat.extensions : null;

    const getDocExt = (doc) => {
      const nameExt = doc.originalName && doc.originalName.includes('.')
        ? '.' + doc.originalName.split('.').pop().toLowerCase()
        : '';
      return (doc.extension || nameExt || '').toLowerCase();
    };

    const detectedFolder = folder === 'all'
      ? AiAgentAssistant.detectFolderIntent(detectedFormat ? topicQuery : cleanQuery, filteredAllDocs, knownFolders)
      : null;

    const folderScopedDocs = detectedFolder
      ? filteredAllDocs.filter(d => AiAgentAssistant.docMatchesFolderNorm(d, detectedFolder.normName))
      : filteredAllDocs;

    const buildFormatClarification = (matchingCount, otherFormatsCount) => {
      if (!detectedFormat) return null;
      return {
        detectedFormatKey: detectedFormat.key,
        detectedFormatLabel: detectedFormat.label,
        extensions: detectedFormat.extensions,
        selectedScope: formatFilter === 'all_formats' ? 'all_formats' : 'only_detected',
        matchingCount,
        otherFormatsCount,
        question: `Detecté que indicaste un archivo **${detectedFormat.label}**. ¿Deseas buscar solo en archivos ${detectedFormat.label} o incluir también otros formatos?`
      };
    };

    const localAiEnabled = localSemanticEnabled !== false;

    // Caso A1: El usuario pidió directamente una carpeta (ej. "carpeta alejandra", "carpeta prueba")
    // -> Mostrar la(s) carpeta(s) encontrada(s) primero, con opción de abrirla o ver su contenido
    if (localAiEnabled && detectedFolder && !detectedFolder.hasTopicTerms && !detectedFolder.wantsFilesList && !detectedFormat) {
      const folderResults = AiAgentAssistant.buildFolderResults(
        detectedFolder.normName,
        detectedFolder.displayName,
        folderScopedDocs,
        knownFolders,
        knownFolderPaths
      );

      const synthesis = folderResults.length === 1
        ? `Se encontró la carpeta **${folderResults[0].name}** (${folderResults[0].fileCount} archivo${folderResults[0].fileCount === 1 ? '' : 's'}).`
        : `Se encontraron **${folderResults.length} carpeta(s)** coincidentes con **${detectedFolder.displayName}**.`;

      return {
        query: cleanQuery,
        resultKind: 'folder',
        synthesis,
        folderResults,
        citations: [],
        totalFound: folderResults.length,
        usedGemini: false,
        engineUsed: 'local-folder',
        matchedFolder: detectedFolder.displayName,
        escalationReason: null,
        formatClarification: null,
        tokenUsage: zeroTokenUsage
      };
    }

    // Caso A2: El usuario pidió explícitamente listar los archivos o un formato dentro de una carpeta (ej. "archivos de carpeta alejandra", "pdf en carpeta prueba")
    if (localAiEnabled && detectedFolder && !detectedFolder.hasTopicTerms) {
      const folderDocsMatchingFormat = activeExtensions
        ? folderScopedDocs.filter(d => activeExtensions.includes(getDocExt(d)))
        : folderScopedDocs;
      const otherFolderFormatsCount = detectedFormat
        ? folderScopedDocs.filter(d => !detectedFormat.extensions.includes(getDocExt(d))).length
        : 0;

      const sortedFolderDocs = [...folderDocsMatchingFormat].sort((a, b) => {
        const appRankA = a.isSystem ? 1 : 0;
        const appRankB = b.isSystem ? 1 : 0;
        if (appRankA !== appRankB) return appRankA - appRankB;
        return String(a.originalName || '').localeCompare(String(b.originalName || ''));
      });

      const folderCitations = sortedFolderDocs.slice(0, 50).map(doc => ({
        documentId: doc.id,
        name: doc.originalName,
        normalizedName: doc.normalizedName || doc.originalName,
        localPath: doc.path,
        folder: doc.isSystem ? `${doc.parentFolder || doc.folder}` : (doc.folder || detectedFolder.displayName),
        inInbox: false,
        isSystem: Boolean(doc.isSystem),
        extension: doc.extension || path.extname(doc.originalName || '').toLowerCase(),
        size: doc.size || 0,
        estimatedPages: Math.max(1, Math.ceil(((doc.content || '').length) / 1800)),
        previewExcerpt: (doc.content || doc.summary || '').replace(/\s+/g, ' ').trim().slice(0, 380),
        page: 1,
        snippet: doc.summary || (doc.content || '').slice(0, 220) || 'Documento dentro de la carpeta solicitada.',
        matchReason: `Archivo ubicado en la carpeta "${detectedFolder.displayName}"`,
        confidence: 100,
        actions: { openFile: true, revealFolder: true }
      }));

      const synthesis = folderCitations.length > 0
        ? `Se encontraron **${folderCitations.length} archivo(s)** en la carpeta **${detectedFolder.displayName}**${useOnlyDetectedFormat ? ` (formato **${detectedFormat.label}**)` : ''}.`
        : `La carpeta **${detectedFolder.displayName}** existe pero no contiene archivos${useOnlyDetectedFormat ? ` en formato **${detectedFormat.label}**` : ''} todavía.`;

      return {
        query: cleanQuery,
        resultKind: 'documents',
        synthesis,
        citations: folderCitations,
        totalFound: folderCitations.length,
        usedGemini: false,
        engineUsed: 'local-folder',
        matchedFolder: detectedFolder.displayName,
        escalationReason: null,
        formatClarification: buildFormatClarification(folderCitations.length, otherFolderFormatsCount),
        tokenUsage: zeroTokenUsage
      };
    }

    const baseSearchPool = detectedFolder && folderScopedDocs.length > 0 ? folderScopedDocs : filteredAllDocs;
    const basePoolIds = detectedFolder && folderScopedDocs.length > 0
      ? new Set(folderScopedDocs.map(d => d.id || d.path))
      : null;

    const targetDocs = activeExtensions
      ? baseSearchPool.filter(d => activeExtensions.includes(getDocExt(d)))
      : baseSearchPool;

    const effectiveQuery = detectedFolder
      ? (detectedFolder.remainingQuery || (detectedFormat ? topicQuery : cleanQuery))
      : (detectedFormat ? topicQuery : cleanQuery);

    // 1. Capa local léxica/literal (solo si la IA Local está activada)
    let lexicalResults = [];
    if (localAiEnabled) {
      lexicalResults = searchEngine.search(effectiveQuery, 50, 0.5, {
        folder,
        includeInbox,
        extensions: activeExtensions
      });
      if (basePoolIds) {
        lexicalResults = lexicalResults.filter(r => basePoolIds.has(r.document?.id || r.document?.path));
      }
    }

    // Si se restringió a un formato (ej. Word), calcular cuántas coincidencias habría en otros formatos para consultarle al usuario
    let otherFormatsCount = 0;
    if (localAiEnabled && detectedFormat) {
      const otherExtDocs = baseSearchPool.filter(d => !detectedFormat.extensions.includes(getDocExt(d)));
      if (otherExtDocs.length > 0) {
        let allLex = searchEngine.search(effectiveQuery, 50, 0.5, { folder, includeInbox });
        if (basePoolIds) {
          allLex = allLex.filter(r => basePoolIds.has(r.document?.id || r.document?.path));
        }
        otherFormatsCount = allLex.filter(r => !detectedFormat.extensions.includes(getDocExt(r.document))).length;
      }
    }

    // 2. Capa local neuronal (multilingual-e5-small): solo se ejecuta si la búsqueda léxica no encontró ya una coincidencia fuerte
    const topLex = lexicalResults[0];
    const hasStrongLexicalMatch = Boolean(
      topLex &&
      (
        (topLex.score >= 0.68 && (topLex.matchedTermsRatio || 0) >= 0.75) ||
        (topLex.metaMatch && topLex.score >= 0.55)
      )
    );

    let semanticResults = [];
    if (localAiEnabled && !hasStrongLexicalMatch && localSemanticEngine && targetDocs.length > 0) {
      try {
        semanticResults = await localSemanticEngine.search(effectiveQuery, targetDocs, 30, {
          folder: detectedFolder ? 'all' : folder,
          includeInbox,
          extensions: activeExtensions,
          allowDownload: allowLocalModelDownload
        });
      } catch {
        semanticResults = [];
      }
    }

    const mergedLocal = localAiEnabled
      ? AiAgentAssistant.mergeLocalResults(lexicalResults, semanticResults)
      : [];

    // Si el usuario indicó un formato (ej. Word), priorizar .docx > .doc > .odt/.rtf
    if (detectedFormat && mergedLocal.length > 0) {
      const priorityRank = (doc) => {
        const ext = getDocExt(doc);
        if (detectedFormat.key === 'word') {
          if (ext === '.docx') return 3;
          if (ext === '.doc') return 2;
          if (ext === '.odt' || ext === '.rtf') return 1;
          return 0;
        }
        return detectedFormat.extensions.includes(ext) ? 2 : 0;
      };

      for (const item of mergedLocal) {
        const rank = priorityRank(item.document);
        if (rank > 0) {
          item.score = Math.min(1, Number((item.score + rank * 0.05).toFixed(4)));
          item._formatRank = rank;
        } else {
          item._formatRank = 0;
        }
      }
      mergedLocal.sort((a, b) => {
        if ((b._formatRank || 0) !== (a._formatRank || 0)) {
          return (b._formatRank || 0) - (a._formatRank || 0);
        }
        return (b.score || 0) - (a.score || 0);
      });
    }

    const meaningfulTermsCount = HybridSearchEngine.tokenize(effectiveQuery).length;
    const escalation = localAiEnabled
      ? AiAgentAssistant.evaluateGeminiEscalation(mergedLocal, localMinConfidence, { meaningfulTermsCount })
      : { shouldEscalate: true, reason: 'local_ai_disabled' };

    const formatCitations = (items) => items.map(res => {
      const doc = res.document;
      return {
        documentId: doc.id,
        name: doc.originalName,
        normalizedName: doc.normalizedName || doc.originalName,
        localPath: doc.path,
        folder: doc.inInbox ? 'Bandeja de Entrada' : (doc.folder || 'Sin carpeta'),
        inInbox: Boolean(doc.inInbox),
        isSystem: Boolean(doc.isSystem),
        extension: doc.extension || path.extname(doc.originalName || '').toLowerCase(),
        size: doc.size || 0,
        estimatedPages: Math.max(1, Math.ceil(((doc.content || '').length) / 1800)),
        previewExcerpt: (doc.content || doc.summary || '').replace(/\s+/g, ' ').trim().slice(0, 380),
        page: res.bestSnippet?.page || 1,
        snippet: res.bestSnippet?.snippet || doc.summary || 'Documento disponible en el sistema.',
        matchReason: res.matchSource === 'semantic-local'
          ? 'Coincidencia semántica detectada por el modelo local'
          : (res.matchSource === 'lexical+semantic' ? 'Coincidencia léxica y semántica local' : undefined),
        confidence: Number(((res.score || 0) * 100).toFixed(1)),
        actions: { openFile: true, revealFolder: true }
      };
    });

    // Si los modelos locales encontraron resultados confiables, responder localmente sin gastar API externa
    if (!escalation.shouldEscalate) {
      const citations = formatCitations(mergedLocal);
      const topDoc = citations[0];
      const usedNeural = mergedLocal.some(r => r.semScore > 0);
      const formatNote = useOnlyDetectedFormat
        ? `*(Filtrado solo en archivos **${detectedFormat.label}** — confirma abajo si deseas incluir otros formatos)*\n\n`
        : '';

      let synthesis = '';
      if (citations.length === 1) {
        synthesis = `${formatNote}He localizado el documento **${topDoc.name}** en *${topDoc.folder}*.\n\n` +
          `En su contenido (pág./secc. ${topDoc.page}), se destaca:\n` +
          `> "${topDoc.snippet}"\n\n` +
          `Puedes abrir directamente este archivo en tu equipo o ver su carpeta contenedora mediante las acciones al pie.`;
      } else {
        const mainSnippets = citations
          .slice(0, 3)
          .map(c => `• **${c.name}** (${c.folder}, pág. ${c.page}): "${c.snippet}"`)
          .join('\n\n');

        synthesis = `${formatNote}Se han identificado **${citations.length} fuentes documentales** con el motor local:\n\n` +
          `${mainSnippets}\n\n` +
          `La fuente con mayor coincidencia es **${topDoc.name}** (Confianza: ${topDoc.confidence}%).`;
      }

      return {
        query: cleanQuery,
        synthesis,
        citations,
        totalFound: citations.length,
        usedGemini: false,
        engineUsed: usedNeural ? 'local-neural' : 'local-lexical',
        escalationReason: null,
        formatClarification: buildFormatClarification(citations.length, otherFormatsCount),
        tokenUsage: zeroTokenUsage
      };
    }

    // 3. Consulta a Gemini API (modo solo Gemini si la IA Local está apagada, o respaldo automático si la local no bastó)
    const cleanGeminiKey = (geminiApiKey || '').trim();
    const geminiEngineTag = localAiEnabled ? 'gemini-fallback' : 'gemini-only';
    if (geminiClient && geminiFallbackEnabled && cleanGeminiKey && targetDocs.length > 0) {
      try {
        const geminiRes = await geminiClient.searchAndSynthesize(
          effectiveQuery,
          targetDocs,
          cleanGeminiKey,
          storage,
          { model: geminiModel }
        );

        if (geminiRes && Array.isArray(geminiRes.citations) && geminiRes.citations.length > 0) {
          return {
            query: cleanQuery,
            synthesis: geminiRes.synthesis,
            citations: geminiRes.citations,
            totalFound: geminiRes.citations.length,
            usedGemini: true,
            engineUsed: geminiEngineTag,
            geminiModel: geminiRes.modelUsed,
            escalationReason: escalation.reason,
            formatClarification: buildFormatClarification(geminiRes.citations.length, otherFormatsCount),
            tokenUsage: geminiRes.tokenUsage || zeroTokenUsage
          };
        }

        if (mergedLocal.length > 0) {
          const weakCitations = formatCitations(mergedLocal);
          return {
            query: cleanQuery,
            synthesis: geminiRes?.synthesis || `El motor local encontró coincidencias débiles y Gemini API confirmó que no hay un ajuste claro para **"${cleanQuery}"**.`,
            citations: weakCitations,
            totalFound: weakCitations.length,
            usedGemini: true,
            engineUsed: geminiEngineTag,
            geminiModel: geminiRes?.modelUsed,
            escalationReason: escalation.reason,
            formatClarification: buildFormatClarification(weakCitations.length, otherFormatsCount),
            tokenUsage: geminiRes?.tokenUsage || zeroTokenUsage
          };
        }

        return {
          query: cleanQuery,
          synthesis: geminiRes?.synthesis || `Gemini API no encontró documentos${useOnlyDetectedFormat ? ` en formato **${detectedFormat.label}**` : ''} que coincidan con **"${cleanQuery}"**.`,
          citations: [],
          totalFound: 0,
          usedGemini: true,
          engineUsed: geminiEngineTag,
          geminiModel: geminiRes?.modelUsed,
          escalationReason: escalation.reason,
          formatClarification: buildFormatClarification(0, otherFormatsCount),
          tokenUsage: geminiRes?.tokenUsage || zeroTokenUsage
        };
      } catch (err) {
        if (mergedLocal.length > 0) {
          const fallbackCitations = formatCitations(mergedLocal);
          return {
            query: cleanQuery,
            synthesis: `Se muestran coincidencias parciales del motor local (no se pudo consultar Gemini API: ${err.message}).`,
            citations: fallbackCitations,
            totalFound: fallbackCitations.length,
            usedGemini: false,
            engineUsed: 'local-partial',
            geminiError: err.message,
            formatClarification: buildFormatClarification(fallbackCitations.length, otherFormatsCount),
            tokenUsage: zeroTokenUsage
          };
        }

        return {
          query: cleanQuery,
          synthesis: localAiEnabled
            ? `No se encontraron coincidencias${useOnlyDetectedFormat ? ` en archivos **${detectedFormat.label}**` : ''} en el modelo local y falló la consulta de respaldo en Gemini API (${err.message}).`
            : `La IA Local está desactivada y falló la consulta directa a Gemini API (${err.message}).`,
          citations: [],
          totalFound: 0,
          usedGemini: !localAiEnabled,
          engineUsed: localAiEnabled ? 'local-only' : 'gemini-only',
          geminiError: err.message,
          formatClarification: buildFormatClarification(0, otherFormatsCount),
          tokenUsage: zeroTokenUsage
        };
      }
    }

    if (!localAiEnabled) {
      return {
        query: cleanQuery,
        synthesis: !geminiFallbackEnabled
          ? 'Tanto la **IA Local** como **Gemini API** están desactivadas. Activa al menos uno de los dos motores en **Configuración**.'
          : (!cleanGeminiKey
            ? 'La **IA Local** está desactivada y aún no has ingresado tu **GEMINI_API_KEY**. Configura tu clave en **Configuración → Motor de IA Híbrida** o vuelve a encender la IA Local.'
            : 'La **IA Local** está desactivada y no hay documentos disponibles en el ámbito seleccionado para consultar con Gemini.'),
        citations: [],
        totalFound: 0,
        usedGemini: false,
        engineUsed: 'none-enabled',
        escalationReason: 'local_ai_disabled',
        formatClarification: null,
        tokenUsage: zeroTokenUsage
      };
    }

    // Si no hay API key de Gemini configurada y el motor local tuvo resultados débiles o nulos
    if (mergedLocal.length > 0) {
      const citations = formatCitations(mergedLocal);
      const topDoc = citations[0];
      return {
        query: cleanQuery,
        synthesis: `Se encontraron coincidencias parciales con el motor local${useOnlyDetectedFormat ? ` en **${detectedFormat.label}**` : ''} (principal: **${topDoc.name}**, ${topDoc.confidence}%).`,
        citations,
        totalFound: citations.length,
        usedGemini: false,
        engineUsed: 'local-partial',
        escalationReason: null,
        formatClarification: buildFormatClarification(citations.length, otherFormatsCount),
        tokenUsage: zeroTokenUsage
      };
    }

    const localModelReady = localSemanticEngine ? localSemanticEngine.isModelCachedOnDisk() : false;
    const noFormatDocsHint = (useOnlyDetectedFormat && targetDocs.length === 0)
      ? ` Actualmente no hay archivos en formato **${detectedFormat.label}** entre los ${filteredAllDocs.length} archivo(s) indexados (si buscas archivos de tu equipo, activa **"Buscar automáticamente en todo mi PC"** en *Configuración* o súbelos en *Explorador*).`
      : '';
    const otherHint = useOnlyDetectedFormat && otherFormatsCount > 0
      ? ` Sin embargo, hay **${otherFormatsCount} coincidencia(s) en otros formatos**; confirma abajo si deseas incluirlos.`
      : '';
    const hintMsg = !localModelReady
      ? ' Puedes activar el modelo semántico local o configurar una API Key gratuita de Gemini en *Configuración* para búsquedas por descripción o trama.'
      : (!cleanGeminiKey ? ' Si deseas respaldo en la nube para descripciones complejas, puedes agregar una API Key gratuita de Gemini en *Configuración*.' : '');

    return {
      query: cleanQuery,
      synthesis: `No se encontraron archivos${useOnlyDetectedFormat ? ` en formato **${detectedFormat.label}**` : ''} que coincidan con **"${cleanQuery}"**${folder !== 'all' ? ' en el ámbito seleccionado' : ''}.${noFormatDocsHint}${otherHint}${hintMsg}`,
      citations: [],
      totalFound: 0,
      usedGemini: false,
      engineUsed: 'local-only',
      escalationReason: null,
      formatClarification: buildFormatClarification(0, otherFormatsCount),
      tokenUsage: zeroTokenUsage
    };
  }

  /**
   * Sugerencia inteligente de clasificación:
   * LAS SUGERENCIAS DE LA IA SE BASAN ESTRICTAMENTE EN FUNCIÓN DE LOS DOCUMENTOS YA CARGADOS.
   * Compara el contenido y términos del nuevo archivo con los documentos existentes en cada carpeta.
   */
  static suggestClassification(fileInfo, classifiedDocs = [], existingFolders = []) {
    const fileName = fileInfo.originalName || path.basename(fileInfo.path || '');
    const ext = path.extname(fileName) || '.pdf';
    const text = (fileInfo.content || fileInfo.summary || fileName).toLowerCase();

    // 1. Inferencia de fecha (AAAA-MM-DD)
    let dateStr = '';
    const dateMatch = text.match(/\b(20\d{2})[-/.](0[1-9]|1[0-2])[-/.](0[1-9]|[12]\d|3[01])\b/);
    if (dateMatch) {
      dateStr = `${dateMatch[1]}-${dateMatch[2]}-${dateMatch[3]}`;
    } else {
      const d = fileInfo.modifiedAt ? new Date(fileInfo.modifiedAt) : new Date();
      const yyyy = d.getFullYear();
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const dd = String(d.getDate()).padStart(2, '0');
      dateStr = `${yyyy}-${mm}-${dd}`;
    }

    // 2. Inferencia en función a los documentos que ya se han cargado en las carpetas
    let bestFolder = '';
    let bestScore = 0;
    let bestMatchingDoc = null;

    const incomingTokens = new Set(HybridSearchEngine.tokenize(`${fileName} ${fileInfo.content || ''}`));

    if (classifiedDocs && classifiedDocs.length > 0) {
      // Agrupar documentos por carpeta
      const docsByFolder = new Map();
      for (const doc of classifiedDocs) {
        if (!doc.folder) continue;
        if (!docsByFolder.has(doc.folder)) docsByFolder.set(doc.folder, []);
        docsByFolder.get(doc.folder).push(doc);
      }

      for (const [folderName, folderDocs] of docsByFolder.entries()) {
        for (const doc of folderDocs) {
          const docTokens = HybridSearchEngine.tokenize(`${doc.originalName} ${doc.content || ''}`);
          if (docTokens.length === 0) continue;

          let matches = 0;
          for (const token of docTokens) {
            if (incomingTokens.has(token)) matches++;
          }

          // Similitud de coseno / solapamiento
          const score = matches / Math.sqrt((incomingTokens.size || 1) * docTokens.length);
          if (score > bestScore) {
            bestScore = score;
            bestFolder = folderName;
            bestMatchingDoc = doc;
          }
        }
      }
    }

    let suggestedFolder = '';
    let isFolderNew = false;
    let reasoning = '';

    if (bestFolder && bestScore > 0.05 && bestMatchingDoc) {
      suggestedFolder = bestFolder;
      isFolderNew = false;
      const pct = Math.min(99, Math.max(30, Math.round(bestScore * 130)));
      reasoning = `Sugerido para la carpeta "${bestFolder}" en función del documento ya cargado "${bestMatchingDoc.originalName}" (${pct}% de coincidencia temática y vocabulario compartido).`;
    } else if (existingFolders && existingFolders.length > 0) {
      // Si no hay match textual fuerte con los docs existentes, comprobar nombres de carpetas
      for (const folder of existingFolders) {
        if (text.includes(folder.toLowerCase()) || fileName.toLowerCase().includes(folder.toLowerCase())) {
          suggestedFolder = folder;
          reasoning = `Sugerido para la carpeta existente "${folder}" por coincidencia de términos clave.`;
          break;
        }
      }
      if (!suggestedFolder) {
        suggestedFolder = existingFolders[0];
        reasoning = `Sugerido ubicar en la carpeta existente "${suggestedFolder}". Puedes seleccionar otra carpeta si lo deseas.`;
      }
    } else {
      // Si aún no hay ninguna carpeta creada ni docs cargados, inferir nombre sugerido para crearla
      if (text.includes('especificaci') || text.includes('requerimiento') || text.includes('sistema')) {
        suggestedFolder = 'Especificaciones';
      } else if (text.includes('apunte') || text.includes('materia') || text.includes('clase')) {
        suggestedFolder = 'Apuntes';
      } else if (text.includes('memorando') || text.includes('oficio')) {
        suggestedFolder = 'Memorandos';
      } else {
        suggestedFolder = 'Documentos_Generales';
      }
      isFolderNew = true;
      reasoning = `Como aún no hay carpetas creadas en tu PC, se sugiere crear la carpeta "${suggestedFolder}" en función al contenido del archivo.`;
    }

    // 3. Inferencia de Nombre Estandarizado: AAAA-MM-DD_Carpeta_Titulo.ext
    const cleanBase = path.basename(fileName, ext)
      .replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ]+/g, '_')
      .replace(/^_+|_+$/g, '');
    const cleanFolderToken = (suggestedFolder || 'Doc').replace(/[^a-zA-Z0-9]+/g, '_');
    const proposedName = `${dateStr}_${cleanFolderToken}_${cleanBase}${ext}`;

    return {
      proposedName,
      suggestedFolder,
      isFolderNew,
      reasoning,
      basedOnDoc: bestMatchingDoc ? bestMatchingDoc.originalName : null,
      confidence: bestScore > 0 ? Number((bestScore * 100).toFixed(1)) : 85.0
    };
  }

  /**
   * Genera un resumen estructurado localmente (100% offline, 0 tokens) extrayendo las ideas de mayor señal del texto.
   */
  static generateLocalAiSummary(doc = {}, fullText = '') {
    const cleanText = (fullText || doc.content || doc.summary || '')
      .replace(/<\/?w:[^>]+>/g, ' ')
      .replace(/\r\n/g, '\n')
      .trim();

    const fileName = doc.originalName || 'Documento';
    const ext = (doc.extension || path.extname(fileName) || '').toLowerCase();
    if (!cleanText || cleanText.length < 15) {
      return `El documento **${fileName}** no contiene texto suficiente extraído para generar un resumen.`;
    }

    const isSpreadsheet = ['.xls', '.xlsx', '.csv', '.ods'].includes(ext);

    const lines = cleanText
      .split(/\n+/)
      .map(l => l.replace(/\s+/g, ' ').trim())
      .filter((l) => {
        if (l.length < (isSpreadsheet ? 4 : 12)) return false;
        if (/^[.\-_=*\d\s,;/+$%()]+$/.test(l)) return false;
        if (isSpreadsheet) {
          // Descartar líneas que son principalmente números, coordenadas de celda (C34, D35) o fórmulas
          const tokens = l.split(/\s+/);
          const numericOrCellTokens = tokens.filter(t => /^([A-Z]{1,3}\d+|[\d.,+-]+|SUM\([^)]*\))$/i.test(t));
          if (tokens.length > 0 && numericOrCellTokens.length / tokens.length > 0.5) return false;
        }
        return true;
      });

    if (isSpreadsheet) {
      const uniqueItems = [];
      const seen = new Set();
      for (const l of lines) {
        const key = HybridSearchEngine.normalizeText(l).slice(0, 60);
        if (!key || seen.has(key)) continue;
        seen.add(key);
        uniqueItems.push(l);
        if (uniqueItems.length >= 8) break;
      }
      if (uniqueItems.length === 0) {
        return `**Resumen de ${fileName}:**\nHoja de cálculo con registros numéricos y tablas sin descripciones extensas de texto.`;
      }
      const lead = uniqueItems[0];
      const bullets = uniqueItems.slice(1).map(c => `• ${c}`).join('\n');
      return bullets
        ? `**Resumen de ${fileName}:**\n${lead}\n\n**Conceptos / Secciones detectadas:**\n${bullets}`
        : `**Resumen de ${fileName}:**\n${lead}`;
    }

    const sentences = cleanText
      .replace(/\s+/g, ' ')
      .split(/(?<=[.!?])\s+/)
      .map(s => s.trim())
      .filter(s => s.length >= 30 && s.length <= 360 && !/\.{4,}/.test(s));

    const candidates = sentences.length >= 3 ? sentences : lines;
    const freq = new Map();
    for (const tok of HybridSearchEngine.tokenize(cleanText.slice(0, 12000))) {
      if (tok.length >= 4) {
        freq.set(tok, (freq.get(tok) || 0) + 1);
      }
    }

    const scored = candidates.slice(0, 120).map((cand, idx) => {
      const toks = HybridSearchEngine.tokenize(cand);
      const uniqueToks = Array.from(new Set(toks));
      let s = 0;
      for (const t of uniqueToks) {
        s += Math.min(6, freq.get(t) || 0);
      }
      if (idx < 6) s += 5;
      if (/\b(objetivo|proposito|resumen|alcance|funcionamiento|modulo|conclusi|proceso|requerimiento|cambio)\b/i.test(cand)) {
        s += 6;
      }
      return { text: cand, score: s / Math.max(4, Math.sqrt(uniqueToks.length)), idx };
    });

    scored.sort((a, b) => b.score - a.score);
    const chosen = [];
    const seenPrefixes = new Set();
    for (const item of scored) {
      const normKey = HybridSearchEngine.normalizeText(item.text).slice(0, 48);
      if (seenPrefixes.has(normKey)) continue;
      seenPrefixes.add(normKey);
      chosen.push(item);
      if (chosen.length >= 5) break;
    }

    chosen.sort((a, b) => a.idx - b.idx);
    const lead = chosen[0]?.text || lines[0] || cleanText.slice(0, 220);
    const bullets = chosen.slice(1).map(c => `• ${c.text}`).join('\n');

    return bullets
      ? `**Resumen de ${fileName}:**\n${lead}\n\n**Puntos clave:**\n${bullets}`
      : `**Resumen de ${fileName}:**\n${lead}`;
  }

  /**
   * Genera el resumen del documento de forma 100% local (sin internet ni consumo de tokens)
   * cuando el usuario pulsa el botón de resumen.
   */
  static async summarizeDocumentAsync(doc, fullText) {
    return {
      ok: true,
      summary: AiAgentAssistant.generateLocalAiSummary(doc, fullText),
      usedGemini: false,
      engineLabel: 'IA Local (Offline)',
      modelUsed: null
    };
  }
}
