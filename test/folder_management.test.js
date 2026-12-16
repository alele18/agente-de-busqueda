import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import http from 'node:http';
import { DesktopAppCore } from '../server/desktop-main.js';

function requestJson(port, method, pathname, body = null) {
  return new Promise((resolve, reject) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: pathname,
        method,
        headers: payload
          ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) }
          : {}
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          const raw = Buffer.concat(chunks).toString('utf8');
          try {
            resolve({ status: res.statusCode, data: raw ? JSON.parse(raw) : {} });
          } catch {
            resolve({ status: res.statusCode, data: raw });
          }
        });
      }
    );
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test('E2E: Seleccionar carpeta/archivos -> crear carpeta nueva, agregar a existente, renombrar y eliminar con seguridad', async () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'gdia_folder_mgmt_'));
  const dataDir = path.join(tempRoot, 'data');
  const workspaceDir = path.join(tempRoot, 'workspace');
  fs.mkdirSync(workspaceDir, { recursive: true });

  const app = new DesktopAppCore(47938, dataDir, workspaceDir);
  const port = await app.startServer();

  try {
    // 1. Importar carpeta seleccionada creando una carpeta nueva en el agente
    const uploadFolderRes = await requestJson(port, 'POST', '/api/folders/upload', {
      folderName: 'Proyectos 2026',
      files: [
        {
          name: 'plan.txt',
          relativePath: 'Proyectos 2026/plan.txt',
          base64: Buffer.from('Plan anual de proyectos 2026', 'utf8').toString('base64')
        }
      ]
    });
    assert.equal(uploadFolderRes.status, 200);
    assert.equal(uploadFolderRes.data.success, true);
    assert.ok(fs.existsSync(path.join(workspaceDir, 'Proyectos 2026', 'plan.txt')));

    // 2. Agregar archivos adicionales a esa carpeta ya existente
    const addFilesRes = await requestJson(port, 'POST', '/api/documents/upload', {
      folderName: 'Proyectos 2026',
      files: [
        {
          fileName: 'presupuesto.txt',
          base64: Buffer.from('Presupuesto aprobado para proyectos', 'utf8').toString('base64')
        }
      ]
    });
    assert.equal(addFilesRes.status, 200);
    assert.equal(addFilesRes.data.success, true);
    assert.ok(fs.existsSync(path.join(workspaceDir, 'Proyectos 2026', 'presupuesto.txt')));

    // 3. Renombrar carpeta
    const renameRes = await requestJson(port, 'POST', '/api/folders/rename', {
      oldName: 'Proyectos 2026',
      newName: 'Trabajo 2026'
    });
    assert.equal(renameRes.status, 200);
    assert.ok(fs.existsSync(path.join(workspaceDir, 'Trabajo 2026', 'plan.txt')));
    assert.ok(fs.existsSync(path.join(workspaceDir, 'Trabajo 2026', 'presupuesto.txt')));

    // 4. Eliminar carpeta moviendo sus archivos de forma segura al Inbox
    const deleteRes = await requestJson(port, 'POST', '/api/folders/delete', {
      folderName: 'Trabajo 2026',
      moveFilesToInbox: true
    });
    assert.equal(deleteRes.status, 200);
    assert.equal(deleteRes.data.movedToInboxCount, 2);
    assert.equal(fs.existsSync(path.join(workspaceDir, 'Trabajo 2026')), false);
    assert.ok(fs.existsSync(path.join(workspaceDir, 'plan.txt')));
    assert.ok(fs.existsSync(path.join(workspaceDir, 'presupuesto.txt')));
  } finally {
    if (app.server) {
      await new Promise((resolve) => app.server.close(resolve));
    }
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});
