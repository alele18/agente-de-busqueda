import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { EventEmitter } from 'events';
import { StorageManager } from '../server/storage.js';
import { HybridSearchEngine } from '../server/search-engine.js';
import { AiAgentAssistant } from '../server/ai-agent.js';
import { LocalSemanticEngine, calibrateE5Similarity } from '../server/semantic-local.js';
import { GeminiSearchClient } from '../server/gemini-client.js';
import { DesktopAppCore } from '../server/desktop-main.js';

class MockHttpRequest extends EventEmitter {
  constructor(method, url, body = null) {
    super();
    this.method = method;
    this.url = url;
    this.headers = { 'content-type': 'application/json' };
    this._body = body ? JSON.stringify(body) : null;
  }

  start() {
    process.nextTick(() => {
      if (this._body) {
        this.emit('data', Buffer.from(this._body));
      }
      this.emit('end');
    });
  }
}

class MockHttpResponse extends EventEmitter {
  constructor() {
    super();
    this.statusCode = 200;
    this.headers = {};
    this.body = '';
  }

  setHeader(k, v) {
    this.headers[k.toLowerCase()] = v;
  }

  writeHead(statusCode, headers = {}) {
    this.statusCode = statusCode;
    Object.assign(this.headers, headers);
  }

  write(chunk) {
    this.body += chunk ? chunk.toString() : '';
  }

  end(chunk) {
    if (chunk) this.body += chunk.toString();
    this.emit('finish');
  }

  json() {
    return JSON.parse(this.body);
  }
}

async function simulateRequest(app, method, url, body = null) {
  const req = new MockHttpRequest(method, url, body);
  const res = new MockHttpResponse();
  const finished = new Promise((resolve) => res.on('finish', () => resolve(res)));
  const handlerPromise = app.handleHttpRequest(req, res);
  req.start();
  await handlerPromise;
  return await finished;
}

test('IA Híbrida: Prioridad al modelo semántico local (NO llama a Gemini si el modelo local encuentra resultados)', async () => {
  const tempDir = path.join(os.tmpdir(), `test_hybrid_local_${Date.now()}`);
  const storage = new StorageManager(tempDir);

  try {
    const docs = [
      {
        id: 'doc_space',
        originalName: 'cronica_estelar.txt',
        path: path.join(tempDir, 'cronica_estelar.txt'),
        folder: 'Literatura',
        hash: 'h_space_1',
        content: 'El protagonista viaja al cosmos en busca de un nuevo hogar para la raza humana.'
      },
      {
        id: 'doc_soup',
        originalName: 'recetario.txt',
        path: path.join(tempDir, 'recetario.txt'),
        folder: 'Cocina',
        hash: 'h_soup_1',
        content: 'Sopa tradicional de tomate con albahaca fresca y aceite de oliva.'
      }
    ];

    const searchEngine = new HybridSearchEngine();
    searchEngine.indexDocuments(docs);

    // Embedder local determinista que asigna vectores cercanos a la descripción parafraseada y al documento espacial
    const localSemantic = new LocalSemanticEngine(storage, {
      customEmbedder: async (text) => {
        const lower = text.toLowerCase();
        if (lower.includes('astronautas') || lower.includes('cosmos') || lower.includes('hogar')) {
          return [0.95, 0.05, 0.0];
        }
        return [0.05, 0.95, 0.0];
      }
    });

    let geminiCalled = false;
    const mockGeminiClient = {
      searchAndSynthesize: async () => {
        geminiCalled = true;
        throw new Error('No debería llamarse a Gemini cuando el modelo local sí encontró coincidencia.');
      }
    };

    const res = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'busco una historia sobre astronautas salvando a la humanidad',
      searchEngine,
      docs,
      {
        localSemanticEngine: localSemantic,
        localSemanticEnabled: true,
        geminiClient: mockGeminiClient,
        geminiApiKey: 'AIzaTestKey123456',
        geminiFallbackEnabled: true,
        storage
      }
    );

    assert.equal(geminiCalled, false);
    assert.equal(res.usedGemini, false);
    assert.equal(res.engineUsed, 'local-neural');
    assert.equal(res.tokenUsage.totalTokens, 0);
    assert.ok(res.citations.length >= 1);
    assert.equal(res.citations[0].documentId, 'doc_space');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('IA Híbrida: Escala automáticamente a Gemini API SOLO cuando el motor local no trae resultados suficientes', async () => {
  const tempDir = path.join(os.tmpdir(), `test_hybrid_gemini_${Date.now()}`);
  const storage = new StorageManager(tempDir);

  try {
    const docs = [
      {
        id: 'doc_clock',
        originalName: 'relato_pueblo.txt',
        path: path.join(tempDir, 'relato_pueblo.txt'),
        folder: 'Novelas',
        hash: 'h_clock_1',
        content: 'Un artesano anciano reparaba péndulos antiguos hasta olvidar el paso de las estaciones.'
      }
    ];

    const searchEngine = new HybridSearchEngine();
    searchEngine.indexDocuments(docs);

    // Embedder local que devuelve vector ortogonal (0 similitud -> sin resultados locales)
    const localSemantic = new LocalSemanticEngine(storage, {
      customEmbedder: async (text) => {
        if (text.startsWith('query:')) return [1, 0, 0];
        return [0, 1, 0];
      }
    });

    let capturedPath = '';
    const geminiClient = new GeminiSearchClient({
      transport: async (pathname) => {
        capturedPath = pathname;
        return {
          usage: {
            total_input_tokens: 420,
            total_output_tokens: 95,
            total_thought_tokens: 35,
            total_tokens: 550
          },
          steps: [
            {
              type: 'model_output',
              content: [
                {
                  type: 'text',
                  text: JSON.stringify({
                    synthesis: 'El relato que buscas es **relato_pueblo.txt**, donde un artesano pierde la noción del tiempo.',
                    matches: [
                      {
                        id: 'doc_clock',
                        confidence: 91,
                        reason: 'Trata sobre un anciano que repara péndulos y olvida el paso de las estaciones.',
                        relevantQuote: 'Un artesano anciano reparaba péndulos antiguos hasta olvidar el paso de las estaciones.'
                      }
                    ]
                  })
                }
              ]
            }
          ]
        };
      }
    });

    const res = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'cuento de un relojero que pierde la noción del tiempo',
      searchEngine,
      docs,
      {
        localSemanticEngine: localSemantic,
        localSemanticEnabled: true,
        geminiClient,
        geminiApiKey: 'AIzaFakeKeyForTest',
        geminiFallbackEnabled: true,
        storage
      }
    );

    assert.equal(capturedPath, '/v1beta/interactions');
    assert.equal(res.usedGemini, true);
    assert.equal(res.engineUsed, 'gemini-fallback');
    assert.equal(res.escalationReason, 'no_local_results');
    assert.equal(res.citations.length, 1);
    assert.equal(res.citations[0].documentId, 'doc_clock');
    assert.ok(res.citations[0].matchReason.includes('péndulos'));
    assert.equal(res.tokenUsage.inputTokens, 420);
    assert.equal(res.tokenUsage.outputTokens, 95);
    assert.equal(res.tokenUsage.thoughtTokens, 35);
    assert.equal(res.tokenUsage.totalTokens, 550);
    assert.equal(res.tokenUsage.contextWindowTokens, 1048576);
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('E2E Configuración IA Híbrida y Consulta en DesktopAppCore', async () => {
  const testPort = 49015;
  const tempDataDir = path.join(os.tmpdir(), `test_ai_cfg_data_${Date.now()}`);
  const tempWsDir = path.join(os.tmpdir(), `test_ai_cfg_ws_${Date.now()}`);
  const app = new DesktopAppCore(testPort, tempDataDir, tempWsDir);

  try {
    const saveRes = await simulateRequest(app, 'POST', '/api/settings/ai', {
      localSemanticEnabled: true,
      geminiFallbackEnabled: true,
      geminiApiKey: 'AIzaSampleSecretKey9876',
      geminiModel: 'gemini-4-hydrogen'
    });
    assert.equal(saveRes.statusCode, 200);
    assert.equal(saveRes.json().geminiConfigured, true);
    assert.equal(saveRes.json().geminiKeyMasked, 'AIzaSa...9876');

    const getRes = await simulateRequest(app, 'GET', '/api/settings/ai');
    assert.equal(getRes.statusCode, 200);
    assert.equal(getRes.json().geminiApiKey, undefined);
    assert.equal(getRes.json().geminiConfigured, true);

    const clearRes = await simulateRequest(app, 'POST', '/api/settings/ai', { clearGeminiKey: true });
    assert.equal(clearRes.statusCode, 200);
    assert.equal(clearRes.json().geminiConfigured, false);

    // La IA Local debe permanecer siempre activa aunque se intente enviar localSemanticEnabled=false
    const tryDisableRes = await simulateRequest(app, 'POST', '/api/settings/ai', { localSemanticEnabled: false });
    assert.equal(tryDisableRes.statusCode, 200);
    assert.equal(tryDisableRes.json().localSemanticEnabled, true);
  } finally {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
    fs.rmSync(tempWsDir, { recursive: true, force: true });
  }
});

test('Calibración de similitud E5 filtra ruido y destaca coincidencias reales', () => {
  assert.equal(calibrateE5Similarity(0.7661), 0);
  const spaceScore = calibrateE5Similarity(0.8615);
  assert.ok(spaceScore > 0.65 && spaceScore < 0.8);
});

test('Detección de formato Word: filtra Word primero, evita falsos positivos ("word" vs "password") y consulta al usuario si incluir otros formatos', async () => {
  const tempDir = path.join(os.tmpdir(), `test_format_word_${Date.now()}`);
  const storage = new StorageManager(tempDir);

  try {
    const docs = [
      {
        id: 'doc_tpl',
        originalName: 'jmxremote.password.template',
        path: 'C:\\Java\\jmxremote.password.template',
        folder: 'Java',
        isSystem: true,
        extension: '.template',
        hash: 'h_tpl',
        content: ''
      },
      {
        id: 'doc_md',
        originalName: 'especificacion_plataforma.md',
        path: path.join(tempDir, 'especificacion_plataforma.md'),
        folder: 'Docs',
        extension: '.md',
        hash: 'h_md',
        content: 'Listado de cambios pendientes para la plataforma web y mejoras de búsqueda.'
      },
      {
        id: 'doc_word',
        originalName: 'cambios_plataforma_v2.docx',
        path: path.join(tempDir, 'cambios_plataforma_v2.docx'),
        folder: 'Proyectos',
        extension: '.docx',
        hash: 'h_word',
        content: 'Lista de ajustes y modificaciones que deben aplicarse en el portal web.'
      }
    ];

    const engine = new HybridSearchEngine();
    engine.indexDocuments(docs);

    const query = 'tengo un archivo word donde estan listados todos los cambios que dedo hacerle a una plataforma';

    // 1. Con formatFilter='auto', debe priorizar estrictamente Word (.doc/.docx), NO devolver .template ni .md, y devolver formatClarification
    const autoRes = await AiAgentAssistant.processNaturalLanguageQueryAsync(query, engine, docs, {
      formatFilter: 'auto',
      geminiClient: {
        searchAndSynthesize: async (_q, targetDocs) => {
          // Si escala a Gemini porque las palabras exactas varían ("ajustes/modificaciones/portal" vs "cambios/plataforma"), Gemini solo debe recibir archivos Word!
          assert.ok(targetDocs.every(d => /\.(docx?|odt|rtf)$/i.test(d.originalName)));
          return {
            synthesis: 'Encontré el archivo Word **cambios_plataforma_v2.docx** con el listado de ajustes para la plataforma.',
            citations: [
              {
                documentId: 'doc_word',
                name: 'cambios_plataforma_v2.docx',
                localPath: docs[2].path,
                folder: 'Proyectos',
                extension: '.docx',
                page: 1,
                snippet: docs[2].content,
                matchReason: 'Coincidencia semántica en documento Word',
                confidence: 92,
                actions: { openFile: true, revealFolder: true }
              }
            ],
            modelUsed: 'gemini-4-hydrogen'
          };
        }
      },
      geminiApiKey: 'AIzaTestWordFilter',
      geminiFallbackEnabled: true,
      storage
    });

    assert.ok(autoRes.formatClarification);
    assert.equal(autoRes.formatClarification.detectedFormatKey, 'word');
    assert.equal(autoRes.formatClarification.selectedScope, 'only_detected');
    assert.ok(autoRes.formatClarification.otherFormatsCount >= 1);
    assert.ok(autoRes.citations.every(c => c.extension === '.docx'));
    assert.ok(!autoRes.citations.some(c => c.name === 'jmxremote.password.template'));

    // 2. Si el usuario elige "Incluir otros formatos" ('all_formats'), ahora sí incluye .md pero sigue SIN falsos positivos de "password"
    const allFmtRes = await AiAgentAssistant.processNaturalLanguageQueryAsync(query, engine, docs, {
      formatFilter: 'all_formats',
      storage
    });
    assert.equal(allFmtRes.formatClarification.selectedScope, 'all_formats');
    assert.ok(allFmtRes.citations.some(c => c.name === 'especificacion_plataforma.md'));
    assert.ok(!allFmtRes.citations.some(c => c.name === 'jmxremote.password.template'));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Prioridad .docx sobre otros formatos y endpoint GET /api/file/preview', async () => {
  const testPort = 49022;
  const tempDataDir = path.join(os.tmpdir(), `test_preview_data_${Date.now()}`);
  const tempWsDir = path.join(os.tmpdir(), `test_preview_ws_${Date.now()}`);
  fs.mkdirSync(path.join(tempWsDir, 'Docs'), { recursive: true });
  const txtPath = path.join(tempWsDir, 'Docs', 'cambios_plataforma.txt');
  fs.writeFileSync(txtPath, 'Primera línea del informe\nCambios a realizar en la plataforma web\nDetalle adicional.');

  const app = new DesktopAppCore(testPort, tempDataDir, tempWsDir);

  try {
    const previewRes = await simulateRequest(app, 'GET', `/api/file/preview?path=${encodeURIComponent(txtPath)}`);
    assert.equal(previewRes.statusCode, 200);
    const pData = previewRes.json();
    assert.equal(pData.kind, 'document');
    assert.ok(pData.lines.length >= 2);
    assert.ok(pData.lines[0].includes('Primera línea'));
    assert.ok(pData.fullTextPreview.includes('plataforma web'));

    const docs = [
      {
        id: 'd_rtf',
        originalName: 'cambios.rtf',
        path: 'C:\\cambios.rtf',
        folder: 'Docs',
        extension: '.rtf',
        size: 1200,
        content: 'Cambios plataforma listados'
      },
      {
        id: 'd_docx',
        originalName: 'cambios.docx',
        path: 'C:\\cambios.docx',
        folder: 'Docs',
        extension: '.docx',
        size: 2400,
        content: 'Cambios plataforma listados'
      }
    ];
    const engine = new HybridSearchEngine();
    engine.indexDocuments(docs);
    const wordRes = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'archivo word cambios plataforma',
      engine,
      docs,
      { formatFilter: 'auto' }
    );
    assert.equal(wordRes.citations[0].name, 'cambios.docx');
    assert.ok(wordRes.citations[0].previewExcerpt.includes('Cambios plataforma'));
  } finally {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
    fs.rmSync(tempWsDir, { recursive: true, force: true });
  }
});

test('Búsqueda por carpeta ("Carpeta prueba"): no trae archivos ajenos y detecta subcarpetas del PC', async () => {
  const tempDir = path.join(os.tmpdir(), `test_folder_intent_${Date.now()}`);
  const storage = new StorageManager(tempDir);

  try {
    const docs = [
      {
        id: 'doc_prueba_pdf',
        originalName: 'sistema de informacio tarea .pdf',
        path: path.join(tempDir, 'Carpeta prueba', 'sistema de informacio tarea .pdf'),
        folder: 'Carpeta prueba',
        extension: '.pdf',
        hash: 'h_p1',
        content: 'Universidad Santa María. Sistema automatizado para memorandos de derecho.'
      },
      {
        id: 'doc_pc_sub',
        originalName: 'acta_reunion.docx',
        path: 'C:\\Users\\Demo\\Desktop\\Carpeta prueba\\acta_reunion.docx',
        folder: 'Desktop',
        parentFolder: 'Carpeta prueba',
        subfolder: 'Carpeta prueba',
        isSystem: true,
        extension: '.docx',
        hash: 'h_p2',
        content: 'Acta de reunión semanal del equipo.'
      },
      {
        id: 'doc_unrelated_drawio',
        originalName: 'diagrama_de_procesos.drawio',
        path: path.join(tempDir, 'diagrama_de_procesos.drawio'),
        folder: 'Bandeja de Entrada',
        inInbox: true,
        extension: '.drawio',
        hash: 'h_draw',
        content: 'Flujo de carpeta y carpetas organizadas en la aplicación.'
      },
      {
        id: 'doc_unrelated_md',
        originalName: 'especificacion_sistema.md',
        path: path.join(tempDir, 'especificacion_sistema.md'),
        folder: 'Bandeja de Entrada',
        inInbox: true,
        extension: '.md',
        hash: 'h_md2',
        content: 'El usuario selecciona una carpeta o crea una nueva carpeta en su PC.'
      }
    ];

    const engine = new HybridSearchEngine();
    engine.indexDocuments(docs);

    // 1. Buscar "carpeta prueba" debe devolver tarjetas de CARPETA ("Carpeta prueba") en lugar de volcar documentos sueltos
    const folderOnlyRes = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'carpeta prueba',
      engine,
      docs,
      {
        knownFolders: ['Carpeta prueba'],
        knownFolderPaths: { 'Carpeta prueba': path.join(tempDir, 'Carpeta prueba') },
        storage
      }
    );
    assert.equal(folderOnlyRes.engineUsed, 'local-folder');
    assert.equal(folderOnlyRes.resultKind, 'folder');
    assert.equal(folderOnlyRes.folderResults.length, 2);
    assert.equal(folderOnlyRes.citations.length, 0);
    assert.ok(folderOnlyRes.folderResults.some(f => f.name === 'Carpeta prueba' && f.fileCount === 1));
    assert.ok(!folderOnlyRes.folderResults.some(f => f.files.some(c => c.documentId === 'doc_unrelated_drawio' || c.documentId === 'doc_unrelated_md')));

    // 1b. Si pide explícitamente los archivos de la carpeta ("archivos de la carpeta prueba"), sí lista los documentos
    const folderFilesRes = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'archivos de la carpeta prueba',
      engine,
      docs,
      { knownFolders: ['Carpeta prueba'], storage }
    );
    assert.equal(folderFilesRes.resultKind, 'documents');
    assert.equal(folderFilesRes.totalFound, 2);
    assert.ok(folderFilesRes.citations.some(c => c.documentId === 'doc_prueba_pdf'));
    assert.ok(folderFilesRes.citations.some(c => c.documentId === 'doc_pc_sub'));

    // 2. Buscar "pdf en la carpeta prueba sobre memorandos" acota por carpeta y formato
    const scopedRes = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'tengo un pdf en la carpeta prueba sobre memorandos',
      engine,
      docs,
      { knownFolders: ['Carpeta prueba'], storage }
    );
    assert.equal(scopedRes.totalFound, 1);
    assert.equal(scopedRes.citations[0].documentId, 'doc_prueba_pdf');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('Precisión léxica y escalado real a Gemini API: coincidencias débiles de 1 palabra no bloquean Gemini ni inflan a 100%', async () => {
  const tempDir = path.join(os.tmpdir(), `test_precision_escalation_${Date.now()}`);
  const storage = new StorageManager(tempDir);

  try {
    const docs = [
      {
        id: 'doc_noise',
        originalName: 'notas_generales.txt',
        path: path.join(tempDir, 'notas_generales.txt'),
        folder: 'General',
        hash: 'h_noise',
        content: 'Hoy revisamos la configuración de red y el servidor del planeta tierra en laboratorio.'
      },
      {
        id: 'doc_story',
        originalName: 'cronicas_espaciales.txt',
        path: path.join(tempDir, 'cronicas_espaciales.txt'),
        folder: 'Lecturas',
        hash: 'h_story',
        content: 'Relato de un joven explorador que aborda una nave estelar hacia mundos lejanos.'
      }
    ];

    const engine = new HybridSearchEngine();
    engine.indexDocuments(docs);

    // La consulta tiene 4+ términos descriptivos y doc_noise solo coincide incidentalmente en 1 ("planeta")
    let geminiWasCalled = false;
    const mockGemini = {
      searchAndSynthesize: async () => {
        geminiWasCalled = true;
        return {
          synthesis: 'El relato buscado es **cronicas_espaciales.txt**.',
          citations: [
            {
              documentId: 'doc_story',
              name: 'cronicas_espaciales.txt',
              localPath: docs[1].path,
              folder: 'Lecturas',
              page: 1,
              snippet: docs[1].content,
              matchReason: 'Coincidencia semántica detectada por Gemini',
              confidence: 94,
              actions: { openFile: true, revealFolder: true }
            }
          ],
          modelUsed: 'gemini-4-hydrogen'
        };
      }
    };

    const res = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'libro donde un niño viaja a otro planeta lejano',
      engine,
      docs,
      {
        geminiClient: mockGemini,
        geminiApiKey: 'AIzaTestPrecision',
        geminiFallbackEnabled: true,
        storage
      }
    );

    assert.equal(geminiWasCalled, true, 'Debe escalar a Gemini API en lugar de devolver 100% por ruido de 1 palabra');
    assert.equal(res.usedGemini, true);
    assert.equal(res.citations[0].documentId, 'doc_story');
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('DesktopAppCore excluye archivos de JRE/SDK (.template, .pf) e indexa subcarpeta real del PC', () => {
  const tempDataDir = path.join(os.tmpdir(), `test_sys_filter_data_${Date.now()}`);
  const tempWsDir = path.join(os.tmpdir(), `test_sys_filter_ws_${Date.now()}`);
  const fakePcDesktop = path.join(os.tmpdir(), `test_sys_pc_${Date.now()}`);
  fs.mkdirSync(path.join(fakePcDesktop, 'Carpeta prueba'), { recursive: true });
  fs.mkdirSync(path.join(fakePcDesktop, 'jre1.8.0', 'lib'), { recursive: true });

  const realDoc = path.join(fakePcDesktop, 'Carpeta prueba', 'informe_cambios.txt');
  const junkTemplate = path.join(fakePcDesktop, 'jre1.8.0', 'lib', 'jmxremote.password.template');
  fs.writeFileSync(realDoc, 'Listado de cambios para la plataforma');
  fs.writeFileSync(junkTemplate, 'template password');

  const app = new DesktopAppCore(0, tempDataDir, tempWsDir);
  try {
    const collected = app.collectSystemDocuments([fakePcDesktop]);
    assert.equal(collected.length, 1);
    assert.equal(collected[0].originalName, 'informe_cambios.txt');
    assert.equal(collected[0].parentFolder, 'Carpeta prueba');
    assert.equal(collected[0].subfolder, 'Carpeta prueba');
  } finally {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
    fs.rmSync(tempWsDir, { recursive: true, force: true });
    fs.rmSync(fakePcDesktop, { recursive: true, force: true });
  }
});

test('POST /api/document/summary genera resumen IA Local (Offline, 0 tokens) bajo demanda y filtra ruido numérico en Excel', async () => {
  const tempDataDir = path.join(os.tmpdir(), `test_summary_data_${Date.now()}`);
  const tempWsDir = path.join(os.tmpdir(), `test_summary_ws_${Date.now()}`);
  fs.mkdirSync(path.join(tempWsDir, 'Instructivos'), { recursive: true });
  const docPath = path.join(tempWsDir, 'Instructivos', 'manual_exportadores.txt');
  fs.writeFileSync(
    docPath,
    'FUNCIONAMIENTO APLICATIVO SERVICIO DECLARACIONES.\n' +
    'Objetivo general: Permitir el registro digital de exportadores y la validación de formularios aduaneros.\n' +
    'Módulo Exportadores: Incluye carga de soportes, consulta de estatus y emisión automática de comprobantes.'
  );

  const app = new DesktopAppCore(0, tempDataDir, tempWsDir);
  try {
    // 1. Resumen 100% local offline (0 tokens) para documento de texto
    const sumRes = await simulateRequest(app, 'POST', '/api/document/summary', {
      filePath: docPath
    });
    assert.equal(sumRes.statusCode, 200);
    const data = sumRes.json();
    assert.equal(data.ok, true);
    assert.equal(data.usedGemini, false);
    assert.equal(data.engineLabel, 'IA Local (Offline)');
    assert.ok(data.summary.includes('manual_exportadores.txt'));
    assert.ok(data.summary.includes('exportadores') || data.summary.includes('Módulo'));

    // 2. Segundo clic devuelve desde caché local
    const cachedRes = await simulateRequest(app, 'POST', '/api/document/summary', {
      filePath: docPath
    });
    assert.equal(cachedRes.statusCode, 200);
    assert.equal(cachedRes.json().cached, true);

    // 3. En hojas de cálculo (.xlsx), filtra fórmulas/números y conserva solo etiquetas descriptivas
    const xlsxSummary = AiAgentAssistant.generateLocalAiSummary(
      { originalName: 'APU.xlsx', extension: '.xlsx' },
      'Análisis de Precios Unitarios - Ingeniería Civil\n67 233 69 68 SUM(F10:F15) 7280\nC34 D34 2.4000000000000004\nPartida 1: Excavación y movimiento de tierras'
    );
    assert.ok(xlsxSummary.includes('Análisis de Precios Unitarios'));
    assert.ok(xlsxSummary.includes('Partida 1'));
    assert.ok(!xlsxSummary.includes('SUM(F10:F15)'));
  } finally {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
    fs.rmSync(tempWsDir, { recursive: true, force: true });
  }
});

test('Apagar IA Local (localSemanticEnabled=false) omite el motor local y consulta SOLO Gemini API', async () => {
  const tempDir = path.join(os.tmpdir(), `test_gemini_only_${Date.now()}`);
  const storage = new StorageManager(tempDir);

  try {
    const docs = [
      {
        id: 'doc_exact',
        originalName: 'informe_financiero_2026.txt',
        path: path.join(tempDir, 'informe_financiero_2026.txt'),
        folder: 'Finanzas',
        hash: 'h_fin_1',
        content: 'Informe financiero anual 2026 con balance general y presupuesto aprobado.'
      }
    ];

    const engine = new HybridSearchEngine();
    engine.indexDocuments(docs);

    let geminiCalls = 0;
    const mockGemini = {
      searchAndSynthesize: async () => {
        geminiCalls++;
        return {
          synthesis: 'Gemini encontró **informe_financiero_2026.txt** directamente.',
          citations: [
            {
              documentId: 'doc_exact',
              name: 'informe_financiero_2026.txt',
              localPath: docs[0].path,
              folder: 'Finanzas',
              page: 1,
              snippet: docs[0].content,
              confidence: 95,
              actions: { openFile: true, revealFolder: true }
            }
          ],
          modelUsed: 'gemini-4-hydrogen',
          tokenUsage: { inputTokens: 120, outputTokens: 40, thoughtTokens: 0, totalTokens: 160, contextWindowTokens: 1048576 }
        };
      }
    };

    // Aunque el texto coincide 100% literalmente en BM25, con IA Local apagada debe ir directo a Gemini
    const resGeminiOnly = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'informe financiero 2026',
      engine,
      docs,
      {
        localSemanticEnabled: false,
        geminiClient: mockGemini,
        geminiApiKey: 'AIzaGeminiOnlyTestKey',
        geminiFallbackEnabled: true,
        storage
      }
    );

    assert.equal(geminiCalls, 1);
    assert.equal(resGeminiOnly.usedGemini, true);
    assert.equal(resGeminiOnly.engineUsed, 'gemini-only');
    assert.equal(resGeminiOnly.escalationReason, 'local_ai_disabled');
    assert.equal(resGeminiOnly.citations.length, 1);

    // Si IA Local está apagada y NO hay clave de Gemini, informa claramente sin responder con motor local
    const resNone = await AiAgentAssistant.processNaturalLanguageQueryAsync(
      'informe financiero 2026',
      engine,
      docs,
      {
        localSemanticEnabled: false,
        geminiClient: mockGemini,
        geminiApiKey: '',
        geminiFallbackEnabled: true,
        storage
      }
    );

    assert.equal(resNone.usedGemini, false);
    assert.equal(resNone.engineUsed, 'none-enabled');
    assert.equal(resNone.citations.length, 0);
    assert.ok(resNone.synthesis.includes('GEMINI_API_KEY'));
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});
