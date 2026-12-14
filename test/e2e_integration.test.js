import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'events';
import os from 'os';
import path from 'path';
import fs from 'fs';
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

  const finished = new Promise((resolve) => {
    res.on('finish', () => resolve(res));
  });

  const handlerPromise = app.handleHttpRequest(req, res);
  req.start();
  await handlerPromise;
  return await finished;
}

test('E2E Desktop Core: Ciclo de vida completo del Agente de Búsqueda y Organización', async () => {
  const testPort = 48999;
  const tempDir = path.join(os.tmpdir(), `test_e2e_${Date.now()}`);
  const app = new DesktopAppCore(testPort, tempDir);

  try {
    // 1. Verificar estado inicial: no hay carpetas si el usuario aún no las ha creado
    const statusRes = await simulateRequest(app, 'GET', '/api/status');
    assert.equal(statusRes.statusCode, 200);
    const statusData = statusRes.json();
    assert.equal(statusData.appName, 'Gestor Documental con Agente IA');
    assert.ok(statusData.inboxCount >= 1, 'Los archivos no clasificados deben estar en Inbox');

    // 2. Crear una carpeta real en la PC
    const createFolderRes = await simulateRequest(app, 'POST', '/api/folders/create', {
      folderName: 'Test_Folder_Academica'
    });
    assert.equal(createFolderRes.statusCode, 200);
    const createdFolder = createFolderRes.json();
    assert.equal(createdFolder.folderName, 'Test_Folder_Academica');

    // 3. Revisar bandeja de entrada (Inbox)
    const inboxRes = await simulateRequest(app, 'GET', '/api/inbox');
    assert.equal(inboxRes.statusCode, 200);
    const inboxList = inboxRes.json();
    assert.ok(inboxList.length >= 1);
    const item = inboxList[0];

    // 4. Aceptar sugerencia y clasificar el archivo en la carpeta creada
    const acceptRes = await simulateRequest(app, 'POST', '/api/inbox/accept', {
      id: item.id,
      targetFolder: 'Test_Folder_Academica',
      targetName: item.suggestion?.proposedName || item.originalName
    });
    assert.equal(acceptRes.statusCode, 200);
    const acceptData = acceptRes.json();
    assert.equal(acceptData.success, true);
    assert.equal(acceptData.targetFolder, 'Test_Folder_Academica');

    // 5. Verificar que el documento ahora está clasificado y el agente puede buscarlo
    const agentRes = await simulateRequest(app, 'POST', '/api/agent/query', {
      query: '¿Qué información tenemos en la carpeta?',
      folder: 'Test_Folder_Academica'
    });
    assert.equal(agentRes.statusCode, 200);
    const agentData = agentRes.json();
    assert.ok(agentData.synthesis.length > 10);
    assert.ok(agentData.citations.length >= 1);
    assert.equal(agentData.citations[0].folder, 'Test_Folder_Academica');

    // 6. Revertir operación mediante Audit Log (Undo)
    const undoRes = await simulateRequest(app, 'POST', '/api/audit-log/undo', {
      operationId: acceptData.operationId
    });
    assert.equal(undoRes.statusCode, 200);
    assert.equal(undoRes.json().success, true);

    // 8. Verificar entrega de Frontend estático
    const htmlRes = await simulateRequest(app, 'GET', '/');
    assert.equal(htmlRes.statusCode, 200);
    assert.ok(htmlRes.body.includes('<!DOCTYPE html>') || htmlRes.body.includes('root'));

  } finally {
    const folderToClean = path.join(path.resolve('.'), 'Test_Folder_Academica');
    if (fs.existsSync(folderToClean)) {
      fs.rmSync(folderToClean, { recursive: true, force: true });
    }
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('E2E Uploads Multi-formato (.doc, .rtf), Organización por Nombre de Carpeta y Búsqueda Centralizada', async () => {
  const testPort = 49001;
  const tempDir = path.join(os.tmpdir(), `test_e2e_central_${Date.now()}`);
  const app = new DesktopAppCore(testPort, tempDir);
  const folderA = `Test_Contratos_${Date.now()}`;
  const folderB = `Test_Renombrada_${Date.now()}`;

  try {
    // 1. Subir archivo binario .doc y archivo .rtf directamente a una carpeta con nombre asignado por el usuario
    const docBytes = Buffer.from('Clausula de confidencialidad y soporte tecnico empresarial', 'utf16le');
    const rtfBytes = Buffer.from('{\\rtf1\\ansi Memorando interno sobre presupuesto anual\\par}', 'utf-8');

    const uploadRes = await simulateRequest(app, 'POST', '/api/documents/upload', {
      folderName: folderA,
      files: [
        { fileName: 'acuerdo_soporte.doc', base64: docBytes.toString('base64') },
        { fileName: 'presupuesto_2026.rtf', base64: rtfBytes.toString('base64') }
      ]
    });
    assert.equal(uploadRes.statusCode, 200);
    const uploadData = uploadRes.json();
    assert.equal(uploadData.success, true);
    assert.equal(uploadData.uploadedCount, 2);
    assert.equal(uploadData.targetFolder, folderA);

    // 2. Búsqueda centralizada (GET /api/search) encuentra el .doc en la carpeta creada
    const searchRes = await simulateRequest(app, 'GET', '/api/search?q=confidencialidad%20soporte&folder=all');
    assert.equal(searchRes.statusCode, 200);
    const searchData = searchRes.json();
    assert.ok(searchData.totalFound >= 1);
    assert.equal(searchData.results[0].document.originalName, 'acuerdo_soporte.doc');
    assert.equal(searchData.results[0].document.folder, folderA);

    // 3. Renombrar carpeta al nombre asignado por el usuario
    const renameRes = await simulateRequest(app, 'POST', '/api/folders/rename', {
      oldName: folderA,
      newName: folderB
    });
    assert.equal(renameRes.statusCode, 200);
    assert.equal(renameRes.json().newName, folderB);

    // 4. Verificar que la búsqueda centralizada refleja inmediatamente el nuevo nombre de carpeta
    const searchAfterRename = await simulateRequest(app, 'GET', '/api/search?q=presupuesto%20anual&folder=all');
    assert.equal(searchAfterRename.statusCode, 200);
    const renameHits = searchAfterRename.json().results;
    assert.ok(renameHits.length >= 1);
    assert.equal(renameHits[0].document.folder, folderB);
    assert.equal(renameHits[0].document.originalName, 'presupuesto_2026.rtf');

    // 5. Subir un archivo suelto al Inbox y confirmar que la búsqueda centralizada también lo encuentra
    const inboxUpload = await simulateRequest(app, 'POST', '/api/documents/upload', {
      folderName: '__INBOX__',
      files: [
        { fileName: 'nota_pendiente_central.txt', base64: Buffer.from('Documento pendiente sobre ciberseguridad institucional', 'utf-8').toString('base64') }
      ]
    });
    assert.equal(inboxUpload.statusCode, 200);
    assert.equal(inboxUpload.json().targetFolder, null);

    const centralInboxSearch = await simulateRequest(app, 'GET', '/api/search?q=ciberseguridad&includeInbox=true');
    assert.equal(centralInboxSearch.statusCode, 200);
    const inboxHits = centralInboxSearch.json().results;
    assert.ok(inboxHits.some(r => r.document.originalName === 'nota_pendiente_central.txt' && r.document.inInbox));

    // 6. Búsqueda portátil en carpetas del sistema (simula otra PC usando monitoredFolders + detección os.homedir)
    const portableDirs = app.getPortablePcDirectories();
    assert.ok(Array.isArray(portableDirs));

    const mockPcFolder = path.join(os.tmpdir(), `mock_pc_docs_${Date.now()}`);
    fs.mkdirSync(path.join(mockPcFolder, 'Subcarpeta_PC'), { recursive: true });
    fs.writeFileSync(path.join(mockPcFolder, 'diagrama_arquitectura.txt'), 'Documento técnico sobre arquitectura de red.');
    fs.writeFileSync(path.join(mockPcFolder, 'Subcarpeta_PC', 'manual_flujo.md'), 'Incluye el diagrama de procesos del sistema.');
    fs.writeFileSync(path.join(mockPcFolder, 'Subcarpeta_PC', 'modelo_datos.drawio'), '<mxfile><diagram name="Diagrama ER"><mxGraphModel><root><mxCell value="Tabla Usuarios"/></root></mxGraphModel></diagram></mxfile>');

    try {
      const addSysRes = await simulateRequest(app, 'POST', '/api/settings/folders', {
        addFolder: mockPcFolder
      });
      assert.equal(addSysRes.statusCode, 200);
      assert.ok(addSysRes.json().systemCount >= 3);

      const sysDocsRes = await simulateRequest(app, 'GET', '/api/system-documents?limit=50');
      assert.equal(sysDocsRes.statusCode, 200);
      assert.ok(sysDocsRes.json().total >= 3);

      const diagramaQuery = await simulateRequest(app, 'POST', '/api/agent/query', {
        query: 'diagrama',
        folder: 'all',
        includeInbox: true
      });
      assert.equal(diagramaQuery.statusCode, 200);
      const qData = diagramaQuery.json();
      assert.ok(qData.citations.some(c => c.name === 'diagrama_arquitectura.txt' && c.isSystem === true));
      assert.ok(qData.citations.some(c => c.name === 'manual_flujo.md' && c.isSystem === true));

      const drawioQuery = await simulateRequest(app, 'POST', '/api/agent/query', {
        query: 'Tabla Usuarios',
        folder: '__SYSTEM__',
        includeInbox: false
      });
      assert.equal(drawioQuery.statusCode, 200);
      assert.ok(drawioQuery.json().citations.some(c => c.name === 'modelo_datos.drawio'));

      // 7. Mover un archivo detectado del PC hacia una carpeta de la app y verificar que se retira de system-documents
      const targetSysDoc = sysDocsRes.json().items.find(d => d.originalName === 'diagrama_arquitectura.txt');
      assert.ok(targetSysDoc);
      const moveSysRes = await simulateRequest(app, 'POST', '/api/documents/move', {
        documentId: targetSysDoc.id,
        filePath: targetSysDoc.path,
        targetFolder: folderB,
        targetName: targetSysDoc.originalName
      });
      assert.equal(moveSysRes.statusCode, 200);
      assert.equal(moveSysRes.json().targetFolder, folderB);

      const sysDocsAfterMove = await simulateRequest(app, 'GET', '/api/system-documents?limit=50');
      assert.equal(sysDocsAfterMove.statusCode, 200);
      assert.ok(!sysDocsAfterMove.json().items.some(d => d.path === targetSysDoc.path));

      const docsInFolderB = await simulateRequest(app, 'GET', `/api/documents?folder=${encodeURIComponent(folderB)}`);
      assert.equal(docsInFolderB.statusCode, 200);
      assert.ok(docsInFolderB.json().some(d => d.originalName === 'diagrama_arquitectura.txt'));
    } finally {
      fs.rmSync(mockPcFolder, { recursive: true, force: true });
    }
  } finally {
    for (const dirName of [folderA, folderB]) {
      const p = path.join(path.resolve('.'), dirName);
      if (fs.existsSync(p)) fs.rmSync(p, { recursive: true, force: true });
    }
    const strayInbox = path.join(path.resolve('.'), 'nota_pendiente_central.txt');
    if (fs.existsSync(strayInbox)) fs.rmSync(strayInbox, { force: true });
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
});

test('E2E Modo Instalado: Workspace independiente (APP_WORKSPACE_DIR) aislado del directorio de programa', async () => {
  const testPort = 49005;
  const tempDataDir = path.join(os.tmpdir(), `test_inst_data_${Date.now()}`);
  const tempWorkspaceDir = path.join(os.tmpdir(), `test_inst_ws_${Date.now()}`);
  const app = new DesktopAppCore(testPort, tempDataDir, tempWorkspaceDir);

  try {
    const statusRes = await simulateRequest(app, 'GET', '/api/status');
    assert.equal(statusRes.statusCode, 200);
    assert.equal(statusRes.json().workspaceDir, path.resolve(tempWorkspaceDir));

    const createRes = await simulateRequest(app, 'POST', '/api/folders/create', {
      folderName: 'Carpeta_Instalada'
    });
    assert.equal(createRes.statusCode, 200);
    assert.ok(fs.existsSync(path.join(tempWorkspaceDir, 'Carpeta_Instalada')));
    assert.ok(!fs.existsSync(path.join(path.resolve('.'), 'Carpeta_Instalada')));

    const uploadRes = await simulateRequest(app, 'POST', '/api/documents/upload', {
      folderName: 'Carpeta_Instalada',
      files: [
        { fileName: 'guia_pc_nueva.txt', base64: Buffer.from('Documento portable instalado en otra PC', 'utf-8').toString('base64') }
      ]
    });
    assert.equal(uploadRes.statusCode, 200);
    assert.ok(fs.existsSync(path.join(tempWorkspaceDir, 'Carpeta_Instalada', 'guia_pc_nueva.txt')));

    const searchRes = await simulateRequest(app, 'GET', '/api/search?q=portable%20instalado&folder=Carpeta_Instalada');
    assert.equal(searchRes.statusCode, 200);
    assert.ok(searchRes.json().results.some(r => r.document.originalName === 'guia_pc_nueva.txt'));

    // Tema Claro / Oscuro persistido en settings.json y /api/status
    const themeRes = await simulateRequest(app, 'POST', '/api/settings/ui', { theme: 'dark' });
    assert.equal(themeRes.statusCode, 200);
    assert.equal(themeRes.json().theme, 'dark');

    // Respaldo ZIP comprimido y descarga
    const backupRes = await simulateRequest(app, 'POST', '/api/backup');
    assert.equal(backupRes.statusCode, 200);
    const backupData = backupRes.json();
    assert.equal(backupData.success, true);
    assert.ok(backupData.backup.fileName.endsWith('.zip'));
    assert.ok(backupData.backup.archivedFilesCount >= 1);

    const statusAfter = await simulateRequest(app, 'GET', '/api/status');
    assert.equal(statusAfter.json().theme, 'dark');
    assert.equal(statusAfter.json().lastBackup.fileName, backupData.backup.fileName);

    const downloadRes = await simulateRequest(
      app,
      'GET',
      `/api/backup/download?file=${encodeURIComponent(backupData.backup.fileName)}`
    );
    assert.equal(downloadRes.statusCode, 200);
    assert.equal(downloadRes.headers['Content-Type'] || downloadRes.headers['content-type'], 'application/zip');
    assert.ok((downloadRes.headers['Content-Length'] || downloadRes.headers['content-length']) > 0);
  } finally {
    fs.rmSync(tempDataDir, { recursive: true, force: true });
    fs.rmSync(tempWorkspaceDir, { recursive: true, force: true });
  }
});
