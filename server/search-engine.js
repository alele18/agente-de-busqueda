export class HybridSearchEngine {
  constructor() {
    this.documents = new Map(); // id -> doc
    this.invertedIndex = new Map(); // term -> Set of docIds
    this.termFreqs = new Map(); // docId -> Map(term -> count)
    this.docLengths = new Map(); // docId -> total words
    this.docCache = new Map(); // docId -> precomputed normalized text, token arrays & vector norm
    this.avgDocLength = 0;
    this.vocabulary = new Set();
  }

  /**
   * Stop words and conversational filler in Spanish (normalized without accents).
   */
  static STOP_WORDS = new Set([
    'de', 'la', 'que', 'el', 'en', 'y', 'a', 'los', 'del', 'se', 'las', 'por', 'un',
    'para', 'con', 'no', 'una', 'su', 'al', 'lo', 'como', 'mas', 'pero', 'sus', 'le',
    'ya', 'o', 'este', 'si', 'porque', 'esta', 'son', 'entre', 'cuando', 'muy',
    'sin', 'sobre', 'ser', 'tiene', 'tambien', 'me', 'hasta', 'hay', 'donde', 'quien',
    'desde', 'todo', 'nos', 'durante', 'todos', 'todas', 'toda', 'uno', 'les', 'ni', 'contra', 'otros',
    'ese', 'eso', 'ante', 'ellos', 'e', 'esto', 'mi', 'antes', 'algunos', 'unos', 'unas',
    'yo', 'otro', 'otras', 'otra', 'tanto', 'esa', 'estos', 'mucho', 'quienes',
    'nada', 'muchos', 'cual', 'cuales', 'sea', 'poco', 'ella', 'estar', 'estas', 'estan', 'algunas', 'algo',
    'nosotros', 'mis', 'tu', 'te', 'ti', 'tus', 'ellas', 'nosotras', 'vosotros',
    'tengo', 'tenemos', 'busco', 'buscar', 'busca', 'encuentra', 'encontrar', 'encuentrame',
    'archivo', 'archivos', 'documento', 'documentos', 'fichero', 'ficheros',
    'carpeta', 'carpetas', 'folder', 'folders', 'directorio', 'directorios',
    'ubicado', 'ubicada', 'guardado', 'guardada', 'llamado', 'llamada', 'titulado', 'titulada',
    'hacer', 'hacerle', 'darle', 'necesito', 'quiero', 'puedes', 'podrias', 'favor',
    'dime', 'muestrame', 'traeme', 'dame', 'acerca', 'creo', 'debo', 'debe', 'deben',
    'listado', 'listados', 'trata', 'contiene'
  ]);

  /**
   * Normalizes text for case-insensitive and accent-insensitive comparison while preserving special characters.
   */
  static normalizeText(text) {
    if (!text) return '';
    return text
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  }

  /**
   * Tokenizes text into normalized words AND special-character/compound tokens
   * so searches with uppercase, lowercase, accents, numbers, and symbols (e.g. C++, C#, $500, 15%, N°42, a@b.com) match accurately.
   */
  static tokenize(text) {
    if (!text) return [];
    const normalized = HybridSearchEngine.normalizeText(text);
    const tokens = [];

    // 1. Compound & special-character tokens (preserving @, #, $, %, &, +, -, _, /, ., °, º, *, =)
    const rawParts = normalized.split(/[\s,;()[\]{}"'<>¿¡!?|]+/);
    for (const part of rawParts) {
      const cleaned = part.replace(/^[.:]+|[.:]+$/g, '');
      if (!cleaned) continue;

      if (cleaned.length >= 1 && !HybridSearchEngine.STOP_WORDS.has(cleaned)) {
        if (/[a-z0-9@#$%&*+=°º€]/.test(cleaned)) {
          tokens.push(cleaned);
        }
      }

      // 2. Also emit alphanumeric sub-tokens so parts of codes/emails/paths are searchable individually
      const subParts = cleaned.split(/[^a-z0-9]+/).filter(Boolean);
      if (subParts.length > 1) {
        for (const sub of subParts) {
          if (sub.length >= 1 && !HybridSearchEngine.STOP_WORDS.has(sub)) {
            tokens.push(sub);
          }
        }
      }
    }

    return tokens;
  }

  static getDocFolderMetadata(doc) {
    if (!doc) return '';
    let pathParent = '';
    if (doc.path) {
      const parts = String(doc.path).split(/[/\\]+/).filter(Boolean);
      if (parts.length >= 2) {
        pathParent = parts[parts.length - 2];
      }
    }
    return [
      doc.folder,
      doc.parentFolder,
      doc.subfolder,
      pathParent,
      doc.category
    ].filter(Boolean).join(' ');
  }

  /**
   * Reindexes all documents in memory with precomputed caches for millisecond searches.
   */
  indexDocuments(docList) {
    this.documents.clear();
    this.invertedIndex.clear();
    this.termFreqs.clear();
    this.docLengths.clear();
    this.docCache.clear();
    this.vocabulary.clear();

    let totalLength = 0;

    for (const doc of docList) {
      this.documents.set(doc.id, doc);

      // Index originalName, folder, parentFolder, subfolder, category, extension, tags, and full content
      const folderMeta = HybridSearchEngine.getDocFolderMetadata(doc);
      const metaRaw = `${doc.originalName || ''} ${doc.normalizedName || ''} ${folderMeta} ${(doc.tags || []).join(' ')}`;
      const searchableRaw = `${metaRaw} ${doc.summary || ''} ${doc.content || ''}`;
      const indexableText = `${metaRaw} ${doc.extension || ''} ${doc.summary || ''} ${doc.content || ''}`;
      const tokens = HybridSearchEngine.tokenize(indexableText);

      const freqMap = new Map();
      for (const t of tokens) {
        freqMap.set(t, (freqMap.get(t) || 0) + 1);
        this.vocabulary.add(t);

        let posting = this.invertedIndex.get(t);
        if (!posting) {
          posting = new Set();
          this.invertedIndex.set(t, posting);
        }
        posting.add(doc.id);
      }

      let docNormSq = 0;
      for (const dCount of freqMap.values()) {
        docNormSq += dCount * dCount;
      }

      const normMeta = HybridSearchEngine.normalizeText(metaRaw);
      const normDoc = HybridSearchEngine.normalizeText(searchableRaw);
      const metaTokenSet = new Set(HybridSearchEngine.tokenize(metaRaw));
      const docTokenSet = new Set(freqMap.keys());

      this.termFreqs.set(doc.id, freqMap);
      this.docLengths.set(doc.id, tokens.length);
      this.docCache.set(doc.id, {
        searchableRaw,
        normMeta,
        normDoc,
        metaTokenSet,
        metaTokensArr: Array.from(metaTokenSet),
        docTokenSet,
        docTokensArr: Array.from(docTokenSet),
        docNormSq
      });
      totalLength += tokens.length;
    }

    this.avgDocLength = docList.length > 0 ? totalLength / docList.length : 1;
  }

  /**
   * Computes BM25 lexical score for a query against a document.
   */
  computeBm25(queryTokens, docId) {
    const k1 = 1.5;
    const b = 0.75;
    const docLen = this.docLengths.get(docId) || 1;
    const freqMap = this.termFreqs.get(docId) || new Map();
    const N = this.documents.size || 1;

    let score = 0;

    for (const token of queryTokens) {
      const docFreq = this.invertedIndex.has(token) ? this.invertedIndex.get(token).size : 0;
      if (docFreq === 0) continue;

      const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
      const tf = freqMap.get(token) || 0;
      const tfNorm = (tf * (k1 + 1)) / (tf + k1 * (1 - b + b * (docLen / this.avgDocLength)));

      score += idf * tfNorm;
    }

    return score;
  }

  /**
   * Computes Semantic Vectorial Cosine Similarity between query and document (O(|queryTokens|) using precomputed docNormSq).
   */
  computeSemanticSimilarity(queryTokens, docId) {
    const freqMap = this.termFreqs.get(docId);
    if (!freqMap) return 0;
    const cached = this.docCache.get(docId);
    const docNorm = cached ? cached.docNormSq : 0;
    if (docNorm === 0) return 0;

    const queryFreqs = new Map();
    for (const t of queryTokens) {
      queryFreqs.set(t, (queryFreqs.get(t) || 0) + 1);
    }

    let dotProduct = 0;
    let queryNorm = 0;
    const normMeta = cached ? cached.normMeta : '';

    for (const [t, qCount] of queryFreqs.entries()) {
      queryNorm += qCount * qCount;

      let dWeight = freqMap.get(t) || 0;
      if (normMeta && normMeta.includes(t)) {
        dWeight += 4.5; // Boost exact metadata/folder alignment
      }

      dotProduct += qCount * dWeight;
    }

    if (queryNorm === 0) return 0;
    return dotProduct / (Math.sqrt(queryNorm) * Math.sqrt(docNorm));
  }

  /**
   * Strips leading/trailing sentence punctuation from a query term while preserving meaningful symbols (C++, C#, $500, 15%, a@b.com, N°42).
   */
  static cleanQueryTerm(term) {
    if (!term) return '';
    return term.replace(/^[¿¡"'(\[.,:;]+|[?!.,"')\],:;]+$/g, '');
  }

  computeLiteralDetails(rawQuery, doc, preParsed = null) {
    const trimmed = preParsed ? preParsed.trimmed : (rawQuery || '').trim();
    if (!trimmed || !doc) {
      return { score: 0, termRatio: 0, termHits: 0, activeTermCount: 0, metaHits: 0, metaMatch: false, fullPhraseMatches: false };
    }

    let cached = doc.id ? this.docCache.get(doc.id) : null;
    if (!cached) {
      const folderMeta = HybridSearchEngine.getDocFolderMetadata(doc);
      const metaRaw = `${doc.originalName || ''} ${doc.normalizedName || ''} ${folderMeta} ${(doc.tags || []).join(' ')}`;
      const searchableRaw = `${metaRaw} ${doc.summary || ''} ${doc.content || ''}`;
      const docTokenSet = new Set(HybridSearchEngine.tokenize(searchableRaw));
      const metaTokenSet = new Set(HybridSearchEngine.tokenize(metaRaw));
      cached = {
        searchableRaw,
        normMeta: HybridSearchEngine.normalizeText(metaRaw),
        normDoc: HybridSearchEngine.normalizeText(searchableRaw),
        metaTokenSet,
        metaTokensArr: Array.from(metaTokenSet),
        docTokenSet,
        docTokensArr: Array.from(docTokenSet)
      };
    }

    const { searchableRaw, normMeta, normDoc, metaTokenSet, metaTokensArr, docTokenSet, docTokensArr } = cached;
    const normQuery = preParsed ? preParsed.normQuery : HybridSearchEngine.normalizeText(HybridSearchEngine.cleanQueryTerm(trimmed) || trimmed);
    const activeTerms = preParsed ? preParsed.activeTerms : (() => {
      const rawTermsAll = trimmed
        .split(/\s+/)
        .map(t => HybridSearchEngine.cleanQueryTerm(t))
        .filter(Boolean);
      const meaningfulTerms = rawTermsAll.filter(t => {
        const nt = HybridSearchEngine.normalizeText(t);
        return nt && !HybridSearchEngine.STOP_WORDS.has(nt) && !['quien', 'cual', 'como', 'donde', 'cuando', 'cuanto', 'cuantos', 'que'].includes(nt);
      });
      return meaningfulTerms.length > 0 ? meaningfulTerms : rawTermsAll;
    })();
    const normalizedTerms = preParsed ? preParsed.normalizedTerms : activeTerms.map(t => HybridSearchEngine.normalizeText(t));
    const queryHasSpecial = preParsed ? preParsed.queryHasSpecial : /[^a-z0-9]/.test(normQuery);
    const cleanPhrase = preParsed ? preParsed.cleanPhrase : normalizedTerms.join(' ');

    let score = 0;

    // 1. Full query phrase match (multi-word, special-char, or exact token — never mid-word substring like "word" in "password")
    const fullPhraseMatches = (
      (normQuery.length >= 2 && ((activeTerms.length >= 2 || queryHasSpecial) ? normDoc.includes(normQuery) : docTokenSet.has(normQuery))) ||
      (activeTerms.length >= 2 && cleanPhrase.length >= 4 && normDoc.includes(cleanPhrase))
    );
    const metaPhraseMatches = (
      (normQuery.length >= 2 && ((activeTerms.length >= 2 || queryHasSpecial) ? normMeta.includes(normQuery) : metaTokenSet.has(normQuery))) ||
      (activeTerms.length >= 2 && cleanPhrase.length >= 4 && normMeta.includes(cleanPhrase))
    );

    if (fullPhraseMatches) {
      score += metaPhraseMatches ? 0.85 : 0.72;
      if (searchableRaw.includes(trimmed)) {
        score += 0.15;
      }
    }

    let termHits = 0;
    let metaHits = 0;
    let exactCaseHits = 0;
    if (activeTerms.length > 0) {
      for (let i = 0; i < activeTerms.length; i++) {
        const term = activeTerms[i];
        const normTerm = normalizedTerms[i];
        if (!normTerm) continue;
        const hasSpecial = /[^a-z0-9]/.test(normTerm);
        const matched = hasSpecial
          ? normDoc.includes(normTerm)
          : (docTokenSet.has(normTerm) || (normTerm.length >= 4 && docTokensArr.some(t => t.startsWith(normTerm))));
        const matchedMeta = hasSpecial
          ? normMeta.includes(normTerm)
          : (metaTokenSet.has(normTerm) || (normTerm.length >= 4 && metaTokensArr.some(t => t.startsWith(normTerm))));

        if (matched) {
          termHits++;
          if (matchedMeta) metaHits++;
          if (searchableRaw.includes(term)) {
            exactCaseHits++;
          }
        }
      }
      const termRatio = termHits / activeTerms.length;
      const metaRatio = metaHits / activeTerms.length;
      const caseRatio = exactCaseHits / activeTerms.length;
      score = Math.max(score, termRatio * 0.62 + metaRatio * 0.22 + caseRatio * 0.08);
    }

    return {
      score: Math.min(1, score),
      termRatio: activeTerms.length > 0 ? termHits / activeTerms.length : 0,
      termHits,
      metaHits,
      metaMatch: metaHits > 0 || metaPhraseMatches,
      fullPhraseMatches,
      activeTermCount: activeTerms.length
    };
  }

  /**
   * Computes exact/substring and special-character match score across full document text and metadata,
   * supporting uppercase, lowercase, accents, and arbitrary symbols while ignoring stop-word substring noise.
   */
  computeLiteralAndSpecialScore(rawQuery, doc) {
    return this.computeLiteralDetails(rawQuery, doc).score;
  }

  /**
   * Extracts the most relevant snippet/passage with multi-line continuation for headings/labels,
   * centering around matched terms (including short lines and special characters).
   */
  extractBestSnippet(content, queryTokens, maxLength = 300, rawQuery = '') {
    if (!content || content.trim().length === 0) {
      return { snippet: 'Sin texto disponible en el documento.', page: 1, matchCount: 0 };
    }

    const lines = content
      .split(/\r?\n+/)
      .map(p => p.trim())
      .filter(p => p.length > 0);

    if (lines.length === 0) {
      return {
        snippet: content.slice(0, maxLength) + (content.length > maxLength ? '...' : ''),
        page: 1,
        matchCount: 0
      };
    }

    const normQuery = HybridSearchEngine.normalizeText(HybridSearchEngine.cleanQueryTerm((rawQuery || '').trim()));
    const rawTerms = (rawQuery || '')
      .trim()
      .split(/\s+/)
      .map(t => HybridSearchEngine.normalizeText(HybridSearchEngine.cleanQueryTerm(t)))
      .filter(t => t && !HybridSearchEngine.STOP_WORDS.has(t) && !['quien', 'cual', 'como', 'donde', 'cuando', 'cuanto', 'cuantos', 'que'].includes(t));

    let bestScore = -1;
    let bestIndex = 0;

    lines.forEach((line, idx) => {
      const normLine = HybridSearchEngine.normalizeText(line);
      const lineTokens = new Set(HybridSearchEngine.tokenize(line));
      const lineTokensArr = Array.from(lineTokens);
      let matches = 0;

      if (normQuery && normQuery.length >= 2 && (rawTerms.length >= 2 || /[^a-z0-9]/.test(normQuery)) && normLine.includes(normQuery)) {
        matches += 12;
      }
      for (const rt of rawTerms) {
        const hasSpecial = /[^a-z0-9]/.test(rt);
        if (hasSpecial ? normLine.includes(rt) : (lineTokens.has(rt) || (rt.length >= 4 && lineTokensArr.some(t => t.startsWith(rt))))) {
          matches += 4;
        }
      }
      for (const qt of queryTokens) {
        if (lineTokens.has(qt)) matches += 1;
      }

      if (matches > bestScore) {
        bestScore = matches;
        bestIndex = idx;
      }
    });

    // Approximate page (assuming ~1800 chars per page)
    const charOffset = lines.slice(0, bestIndex).reduce((acc, p) => acc + p.length, 0);
    const approximatePage = Math.max(1, Math.floor(charOffset / 1800) + 1);

    // Combine matched line with following lines if the matched line is a heading/short line (e.g. "INTEGRANTES:", "Objetivo general:", "DOCENTE:")
    let combined = lines[bestIndex];
    let nextIdx = bestIndex + 1;
    while (
      nextIdx < lines.length &&
      combined.length < 220 &&
      (lines[bestIndex].endsWith(':') || lines[bestIndex].length < 100 || combined.length < 120)
    ) {
      const candidate = `${combined} ${lines[nextIdx]}`;
      if (candidate.length > maxLength && combined.length >= 60) break;
      combined = candidate;
      nextIdx++;
      if (nextIdx - bestIndex >= 4) break;
    }

    let cleanSnippet = combined.replace(/\s+/g, ' ').trim();
    if (cleanSnippet.length > maxLength) {
      const normSnippet = HybridSearchEngine.normalizeText(cleanSnippet);
      let hitPos = normQuery ? normSnippet.indexOf(normQuery) : -1;
      if (hitPos === -1) {
        for (const rt of [...rawTerms, ...queryTokens]) {
          const p = rt ? normSnippet.indexOf(rt) : -1;
          if (p !== -1) {
            hitPos = p;
            break;
          }
        }
      }
      if (hitPos > maxLength * 0.4) {
        const start = Math.max(0, hitPos - Math.floor(maxLength / 3));
        const end = Math.min(cleanSnippet.length, start + maxLength);
        cleanSnippet = (start > 0 ? '...' : '') + cleanSnippet.slice(start, end) + (end < cleanSnippet.length ? '...' : '');
      } else {
        cleanSnippet = cleanSnippet.slice(0, maxLength) + '...';
      }
    }

    return {
      snippet: cleanSnippet,
      page: approximatePage,
      matchCount: Math.max(0, bestScore)
    };
  }

  /**
   * Executes Centralized Hybrid Search (Lexical + Semantic + Exact/Special-Char) with Reranking across all indexed documents.
   * @param {string} queryString
   * @param {number} topK
   * @param {number} alpha - Weight of lexical score (0 to 1, default 0.5)
   * @param {object} options - Optional filters: { folder, includeInbox }
   */
  search(queryString, topK = 10, alpha = 0.5, options = {}) {
    const { folder = 'all', includeInbox = true, extensions = null } = options || {};
    const extFilterSet = Array.isArray(extensions) && extensions.length > 0
      ? new Set(extensions.map(e => e.toLowerCase()))
      : null;

    const matchesFilter = (doc) => {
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
    };

    const trimmedQuery = (queryString || '').trim();
    const queryTokens = HybridSearchEngine.tokenize(trimmedQuery);

    if (!trimmedQuery) {
      // If query is empty, return latest indexed documents matching filter
      return Array.from(this.documents.values())
        .filter(matchesFilter)
        .slice(0, topK)
        .map(doc => ({
          document: doc,
          score: 0,
          lexicalScore: 0,
          semanticScore: 0,
          matchedTermsRatio: 0,
          bestSnippet: { snippet: doc.summary || '', page: 1, matchCount: 0 }
        }));
    }

    const results = [];
    let maxLexical = 0.0001;
    let maxSemantic = 0.0001;

    // Pre-parse query once outside the loop
    const rawTermsAll = trimmedQuery
      .split(/\s+/)
      .map(t => HybridSearchEngine.cleanQueryTerm(t))
      .filter(Boolean);
    const meaningfulTerms = rawTermsAll.filter(t => {
      const nt = HybridSearchEngine.normalizeText(t);
      return nt && !HybridSearchEngine.STOP_WORDS.has(nt) && !['quien', 'cual', 'como', 'donde', 'cuando', 'cuanto', 'cuantos', 'que'].includes(nt);
    });
    const activeTerms = meaningfulTerms.length > 0 ? meaningfulTerms : rawTermsAll;
    const normalizedTerms = activeTerms.map(t => HybridSearchEngine.normalizeText(t));
    const normQuery = HybridSearchEngine.normalizeText(HybridSearchEngine.cleanQueryTerm(trimmedQuery) || trimmedQuery);
    const queryHasSpecial = /[^a-z0-9]/.test(normQuery);
    const hasSpecialTerm = normalizedTerms.some(nt => /[^a-z0-9]/.test(nt));
    const preParsed = {
      trimmed: trimmedQuery,
      normQuery,
      activeTerms,
      normalizedTerms,
      queryHasSpecial,
      cleanPhrase: normalizedTerms.join(' ')
    };

    // Fast candidate selection via invertedIndex + vocabulary prefix scan (avoids scanning thousands of unrelated docs)
    let candidateEntries = null;
    if (!hasSpecialTerm && (queryTokens.length > 0 || normalizedTerms.length > 0)) {
      const candidateIds = new Set();
      const lookupTerms = new Set([...queryTokens, ...normalizedTerms.filter(Boolean)]);
      const prefixTerms = normalizedTerms.filter(nt => nt && nt.length >= 4);

      for (const t of lookupTerms) {
        const posting = this.invertedIndex.get(t);
        if (posting) {
          for (const id of posting) candidateIds.add(id);
        }
      }

      if (prefixTerms.length > 0) {
        for (const vocabToken of this.vocabulary) {
          for (let i = 0; i < prefixTerms.length; i++) {
            if (vocabToken.startsWith(prefixTerms[i])) {
              const posting = this.invertedIndex.get(vocabToken);
              if (posting) {
                for (const id of posting) candidateIds.add(id);
              }
              break;
            }
          }
        }
      }

      candidateEntries = [];
      for (const id of candidateIds) {
        const doc = this.documents.get(id);
        if (doc) candidateEntries.push([id, doc]);
      }
    }

    const iterableDocs = candidateEntries !== null ? candidateEntries : this.documents.entries();

    // Calculate raw scores across candidate documents
    const scoredDocs = [];
    for (const [docId, doc] of iterableDocs) {
      if (!matchesFilter(doc)) continue;
      const lexScore = queryTokens.length > 0 ? this.computeBm25(queryTokens, docId) : 0;
      const semScore = queryTokens.length > 0 ? this.computeSemanticSimilarity(queryTokens, docId) : 0;
      const literalDetails = this.computeLiteralDetails(trimmedQuery, doc, preParsed);
      const literalScore = literalDetails.score;

      if (lexScore > maxLexical) maxLexical = lexScore;
      if (semScore > maxSemantic) maxSemantic = semScore;

      scoredDocs.push({ doc, lexScore, semScore, literalScore, literalDetails });
    }

    // Normalize with bounded absolute calibration + strict multi-term coverage filtering
    for (const { doc, lexScore, semScore, literalScore, literalDetails } of scoredDocs) {
      const absLex = lexScore > 0 ? lexScore / (lexScore + 2.4) : 0;
      const relLex = maxLexical > 0 ? lexScore / maxLexical : 0;
      let normLex = 0.65 * absLex + 0.35 * relLex;
      let normSem = Math.min(1, semScore * 1.45);

      const coverage = literalDetails.termRatio || 0;
      const activeCount = literalDetails.activeTermCount || 0;
      const termHits = literalDetails.termHits || 0;

      // Filtrar ruido incidental en consultas de múltiples palabras (evita traer decenas de archivos por 1 sola palabra genérica)
      if (activeCount >= 4 && termHits < 2 && !literalDetails.fullPhraseMatches) {
        continue;
      }

      if (activeCount >= 2 && coverage < 0.5 && !literalDetails.metaMatch) {
        const penalty = 0.22 + 0.55 * coverage;
        normLex *= penalty;
        normSem *= penalty;
      }

      let hybridScore = alpha * normLex + (1 - alpha) * normSem;

      // Boost with literal/case/special-character/metadata match
      if (literalScore > 0) {
        hybridScore = Math.min(1, Math.max(hybridScore, literalScore * 0.72) + literalScore * 0.28);
      }

      // Priority for organized app folder documents and metadata hits
      if (!doc.inInbox && !doc.isSystem && hybridScore > 0) {
        hybridScore = Math.min(1, hybridScore * 1.05);
      }
      if (literalDetails.metaMatch && hybridScore > 0) {
        hybridScore = Math.min(1, hybridScore * 1.08);
      }

      const minThreshold = activeCount >= 3 ? 0.24 : 0.14;
      if (hybridScore > minThreshold || literalScore >= 0.45) {
        results.push({
          document: doc,
          score: Number(hybridScore.toFixed(4)),
          lexicalScore: Number(normLex.toFixed(4)),
          semanticScore: Number(normSem.toFixed(4)),
          matchedTermsRatio: Number(coverage.toFixed(2)),
          matchedTermsCount: termHits,
          metaMatch: Boolean(literalDetails.metaMatch),
          totalQueryTerms: activeCount,
          bestSnippet: null
        });
      }
    }

    // Sort descending by hybrid score FIRST, then compute snippets ONLY for topK winners
    results.sort((a, b) => b.score - a.score);
    const topResults = results.slice(0, topK);
    for (const item of topResults) {
      item.bestSnippet = this.extractBestSnippet(item.document.content, queryTokens, 300, trimmedQuery);
    }
    return topResults;
  }
}
