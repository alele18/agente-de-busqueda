import https from 'https';

const GEMINI_BASE_HOST = 'generativelanguage.googleapis.com';
const DEFAULT_REASONING_MODEL = 'gemini-4-hydrogen';
const DEFAULT_FALLBACK_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_EMBEDDING_MODEL = 'gemini-embedding-001';

/**
 * Ejecuta una petición HTTPS JSON compatible con Node.js 18+.
 */
function postJson(pathname, apiKey, body, timeoutMs = 25000) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(body);
    const req = https.request(
      {
        hostname: GEMINI_BASE_HOST,
        port: 443,
        path: pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
          'x-goog-api-key': apiKey
        }
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf-8');
          let parsed = null;
          try {
            parsed = raw ? JSON.parse(raw) : {};
          } catch {
            parsed = { raw };
          }
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(parsed);
          } else {
            const msg = parsed?.error?.message || `HTTP ${res.statusCode}`;
            const err = new Error(msg);
            err.statusCode = res.statusCode;
            err.details = parsed;
            reject(err);
          }
        });
      }
    );

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error('Tiempo de espera agotado al contactar Gemini API.'));
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

function cosineSimilarity(vecA, vecB) {
  if (!Array.isArray(vecA) || !Array.isArray(vecB) || vecA.length === 0 || vecA.length !== vecB.length) {
    return 0;
  }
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

function extractTextFromInteraction(interaction) {
  if (!interaction || typeof interaction !== 'object') return '';
  if (typeof interaction.output_text === 'string' && interaction.output_text.trim()) {
    return interaction.output_text.trim();
  }
  const steps = Array.isArray(interaction.steps) ? interaction.steps : [];
  const parts = [];
  for (const step of steps) {
    if (step?.type === 'model_output' && Array.isArray(step.content)) {
      for (const block of step.content) {
        if (block?.type === 'text' && typeof block.text === 'string') {
          parts.push(block.text);
        }
      }
    }
  }
  if (parts.length > 0) return parts.join('\n').trim();

  const outputs = Array.isArray(interaction.outputs) ? interaction.outputs : [];
  for (const out of outputs) {
    if (out?.type === 'text' && typeof out.text === 'string') {
      parts.push(out.text);
    }
  }
  if (parts.length > 0) return parts.join('\n').trim();

  const candParts = interaction?.candidates?.[0]?.content?.parts;
  if (Array.isArray(candParts)) {
    for (const p of candParts) {
      if (typeof p?.text === 'string') parts.push(p.text);
    }
  }
  return parts.join('\n').trim();
}

function parseJsonFromModelText(rawText) {
  if (!rawText) return null;
  const trimmed = rawText.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(candidate.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

export class GeminiSearchClient {
  constructor({ transport = postJson } = {}) {
    this.transport = transport;
  }

  async embedText(text, apiKey, taskType = 'RETRIEVAL_QUERY', title = undefined) {
    const cleanText = (text || '').trim().slice(0, 6000);
    if (!cleanText) return null;

    const embedContentConfig = {
      taskType,
      outputDimensionality: 768
    };
    if (title && taskType === 'RETRIEVAL_DOCUMENT') {
      embedContentConfig.title = title.slice(0, 120);
    }

    const res = await this.transport(
      `/v1beta/models/${DEFAULT_EMBEDDING_MODEL}:embedContent`,
      apiKey,
      {
        model: `models/${DEFAULT_EMBEDDING_MODEL}`,
        content: {
          parts: [{ text: cleanText }]
        },
        embedContentConfig
      },
      15000
    );

    const values = res?.embedding?.values;
    return Array.isArray(values) ? values : null;
  }

  async createInteraction(apiKey, { model = DEFAULT_REASONING_MODEL, systemInstruction, input, maxOutputTokens = 1100 }) {
    const body = {
      model,
      input,
      store: false,
      generation_config: {
        max_output_tokens: maxOutputTokens
      }
    };
    if (systemInstruction) {
      body.system_instruction = systemInstruction;
    }
    return await this.transport('/v1beta/interactions', apiKey, body, 30000);
  }

  async testConnection(apiKey) {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      return { ok: false, error: 'Ingresa una API Key de Gemini.' };
    }
    try {
      const vec = await this.embedText('prueba de conexión', cleanKey, 'RETRIEVAL_QUERY');
      if (Array.isArray(vec) && vec.length > 0) {
        return { ok: true, model: DEFAULT_EMBEDDING_MODEL, dimensions: vec.length };
      }
      return { ok: false, error: 'La respuesta de Gemini no incluyó vector de embedding.' };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  /**
   * Selecciona candidatos con embeddings de Gemini (si hay muchos documentos)
   * y razona como bibliotecario usando Gemini Interactions API.
   */
  async searchAndSynthesize(query, docs = [], apiKey, storage = null, options = {}) {
    const cleanKey = (apiKey || '').trim();
    if (!cleanKey) {
      throw new Error('No hay API Key de Gemini configurada.');
    }
    if (!docs || docs.length === 0) {
      return {
        synthesis: 'No hay documentos disponibles en el ámbito seleccionado para consultar con Gemini.',
        citations: [],
        modelUsed: options.model || DEFAULT_REASONING_MODEL,
        tokenUsage: {
          inputTokens: 0,
          outputTokens: 0,
          thoughtTokens: 0,
          cachedTokens: 0,
          totalTokens: 0,
          contextWindowTokens: 1048576,
          embeddedDocsCount: 0
        }
      };
    }

    // Preordenar documentos para priorizar carpetas de la app, Inbox y coincidencias preliminares antes de recortar
    const queryTerms = (query || '')
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .split(/[^a-z0-9]+/)
      .filter(t => t.length >= 3);

    const quickScore = (d) => {
      let s = d.isSystem ? 0 : (d.inInbox ? 2 : 3);
      if (queryTerms.length > 0) {
        const hay = `${d.originalName || ''} ${d.folder || ''} ${d.parentFolder || ''} ${d.summary || ''} ${(d.content || '').slice(0, 1500)}`
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '');
        for (const t of queryTerms) {
          if (hay.includes(t)) {
            s += 2;
          } else if (t.length >= 5 && hay.includes(t.slice(0, 5))) {
            s += 1;
          }
        }
      }
      return s;
    };

    const prioritizedDocs = [...docs].sort((a, b) => quickScore(b) - quickScore(a));
    let candidateDocs = prioritizedDocs;
    let embeddedDocsCount = 0;

    // Si hay muchos documentos, preseleccionar los 20 más cercanos usando gemini-embedding-001 (cacheado por hash)
    if (prioritizedDocs.length > 25) {
      try {
        const vectorCache = storage ? storage.readJson('gemini_vectors.json', {}) : {};
        let cacheDirty = false;
        const queryVec = await this.embedText(query, cleanKey, 'RETRIEVAL_QUERY');

        if (queryVec) {
          embeddedDocsCount += 1;
          const scored = [];
          const toEmbed = [];
          const MAX_NEW_EMBEDS_PER_QUERY = 40;

          for (const doc of prioritizedDocs) {
            const docKey = doc.id || doc.path;
            const entry = vectorCache[docKey];
            if (entry && entry.hash === doc.hash && Array.isArray(entry.vec)) {
              scored.push({ doc, sim: cosineSimilarity(queryVec, entry.vec) });
            } else if (toEmbed.length < MAX_NEW_EMBEDS_PER_QUERY) {
              toEmbed.push(doc);
            } else {
              scored.push({ doc, sim: 0 });
            }
          }

          // Generar embeddings nuevos en lotes de 5 en paralelo para acelerar la respuesta
          for (let i = 0; i < toEmbed.length; i += 5) {
            const batch = toEmbed.slice(i, i + 5);
            const batchVecs = await Promise.all(
              batch.map(async (doc) => {
                const folderCtx = [doc.folder, doc.parentFolder].filter(Boolean).join(' / ');
                const docText = `${doc.originalName || ''} | ${folderCtx}\n${(doc.content || doc.summary || '').slice(0, 2800)}`;
                try {
                  return await this.embedText(docText, cleanKey, 'RETRIEVAL_DOCUMENT', doc.originalName);
                } catch {
                  return null;
                }
              })
            );
            batch.forEach((doc, idx) => {
              const vec = batchVecs[idx];
              const docKey = doc.id || doc.path;
              if (vec) {
                vectorCache[docKey] = { hash: doc.hash, vec };
                cacheDirty = true;
                embeddedDocsCount += 1;
                scored.push({ doc, sim: cosineSimilarity(queryVec, vec) });
              } else {
                scored.push({ doc, sim: 0 });
              }
            });
          }

          if (cacheDirty && storage) {
            storage.writeJson('gemini_vectors.json', vectorCache);
          }

          scored.sort((a, b) => b.sim - a.sim);
          candidateDocs = scored.slice(0, 20).map(s => s.doc);
        }
      } catch {
        // Si falla el prefiltrado por embeddings (ej. cuota), usar los primeros 25 priorizados
        candidateDocs = prioritizedDocs.slice(0, 25);
      }
    }

    const docMap = new Map(candidateDocs.map(d => [d.id, d]));
    const catalog = candidateDocs.slice(0, 25).map(d => {
      const excerpt = (d.content || d.summary || '').replace(/\s+/g, ' ').trim().slice(0, 1200);
      const folderLabel = d.inInbox
        ? 'Bandeja de Entrada'
        : ([d.folder, d.parentFolder].filter(Boolean).join(' / ') || 'Sin carpeta');
      return {
        id: d.id,
        name: d.originalName,
        folder: folderLabel,
        excerpt
      };
    });

    const systemInstruction =
      'Eres un asistente bibliotecario experto en búsqueda documental semántica. ' +
      'El usuario describe de qué trata un documento con sus propias palabras (sin recordar necesariamente el título ni frases textuales). ' +
      'Analiza exclusivamente los documentos proporcionados en el catálogo. NUNCA inventes documentos ni IDs. ' +
      'Responde ÚNICAMENTE con un objeto JSON válido con esta estructura exacta: ' +
      '{"synthesis":"explicación clara en español de qué documento(s) coinciden con la descripción o si ninguno coincide","matches":[{"id":"id_del_doc","confidence":85,"reason":"por qué coincide con la descripción del usuario","relevantQuote":"fragmento breve del texto proporcionado"}]}';

    const userPrompt =
      `Descripción o pregunta del usuario:\n"${query}"\n\n` +
      `Catálogo de documentos disponibles (${catalog.length}):\n` +
      JSON.stringify(catalog);

    const modelToUse = options.model || DEFAULT_REASONING_MODEL;
    let interaction;
    let actualModel = modelToUse;
    try {
      interaction = await this.createInteraction(cleanKey, {
        model: modelToUse,
        systemInstruction,
        input: userPrompt,
        maxOutputTokens: 1100
      });
    } catch (err) {
      if (modelToUse !== DEFAULT_FALLBACK_MODEL && err.statusCode !== 401 && err.statusCode !== 403) {
        actualModel = DEFAULT_FALLBACK_MODEL;
        interaction = await this.createInteraction(cleanKey, {
          model: DEFAULT_FALLBACK_MODEL,
          systemInstruction,
          input: userPrompt,
          maxOutputTokens: 1100
        });
      } else {
        throw err;
      }
    }

    const rawUsage = interaction?.usage || interaction?.usageMetadata || {};
    const inputTokens = Number(rawUsage.total_input_tokens ?? rawUsage.initial_input_tokens ?? rawUsage.promptTokenCount ?? 0) || 0;
    const outputTokens = Number(rawUsage.total_output_tokens ?? rawUsage.candidatesTokenCount ?? 0) || 0;
    const thoughtTokens = Number(rawUsage.total_thought_tokens ?? rawUsage.thoughtsTokenCount ?? 0) || 0;
    const cachedTokens = Number(rawUsage.total_cached_tokens ?? rawUsage.cachedContentTokenCount ?? 0) || 0;
    const rawTotal = Number(rawUsage.total_tokens ?? rawUsage.totalTokenCount ?? 0) || 0;
    const totalTokens = rawTotal > 0 ? rawTotal : (inputTokens + outputTokens + thoughtTokens);

    const tokenUsage = {
      inputTokens,
      outputTokens,
      thoughtTokens,
      cachedTokens,
      totalTokens,
      contextWindowTokens: 1048576,
      embeddedDocsCount
    };

    const rawText = extractTextFromInteraction(interaction);
    const parsed = parseJsonFromModelText(rawText);

    if (!parsed || !Array.isArray(parsed.matches)) {
      return {
        synthesis: rawText || 'Gemini analizó los documentos pero no encontró coincidencias claras con tu descripción.',
        citations: [],
        modelUsed: actualModel,
        tokenUsage
      };
    }

    const citations = [];
    const seenIds = new Set();
    for (const m of parsed.matches) {
      const doc = docMap.get(m?.id);
      if (!doc || seenIds.has(doc.id)) continue;
      seenIds.add(doc.id);

      const snippet = (m.relevantQuote || doc.summary || (doc.content || '').slice(0, 260) || 'Coincidencia semántica detectada por Gemini.').trim();
      const conf = typeof m.confidence === 'number'
        ? Math.min(100, Math.max(1, Number(m.confidence.toFixed(1))))
        : 80;

      citations.push({
        documentId: doc.id,
        name: doc.originalName,
        normalizedName: doc.normalizedName || doc.originalName,
        localPath: doc.path,
        folder: doc.inInbox ? 'Bandeja de Entrada' : (doc.folder || 'Sin carpeta'),
        inInbox: Boolean(doc.inInbox),
        isSystem: Boolean(doc.isSystem),
        extension: doc.extension || '',
        size: doc.size || 0,
        estimatedPages: Math.max(1, Math.ceil(((doc.content || '').length) / 1800)),
        previewExcerpt: (doc.content || doc.summary || '').replace(/\s+/g, ' ').trim().slice(0, 380),
        page: 1,
        snippet,
        matchReason: m.reason || 'Coincidencia semántica detectada por Gemini',
        confidence: conf,
        actions: { openFile: true, revealFolder: true }
      });
    }

    citations.sort((a, b) => (b.confidence || 0) - (a.confidence || 0));

    return {
      synthesis: parsed.synthesis || (citations.length > 0
        ? `Gemini encontró ${citations.length} documento(s) relacionados con tu descripción.`
        : 'Gemini no encontró ningún documento que corresponda a esa descripción.'),
      citations,
      modelUsed: actualModel,
      tokenUsage
    };
  }
}
