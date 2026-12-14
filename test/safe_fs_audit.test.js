import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { StorageManager } from '../server/storage.js';
import { SafeFileSystem } from '../server/safe-fs.js';

test('SafeFileSystem: Operación no destructiva con bitácora de auditoría y Reversión (Undo)', () => {
  const tempDir = path.join(os.tmpdir(), `test_safefs_${Date.now()}`);
  const storage = new StorageManager(tempDir);
  const safeFs = new SafeFileSystem(storage);

  const inboxFile = path.join(tempDir, 'inbox_documento.txt');
  fs.writeFileSync(inboxFile, 'Contenido original para mover.');

  const targetPath = path.join(tempDir, 'organizados', '2026-03-20_Documento_Organizado.txt');

  // 1. Move and rename
  const moveRes = safeFs.moveOrRename(inboxFile, targetPath, 'doc_123', 'Prueba de organización');
  assert.equal(moveRes.success, true);
  assert.ok(fs.existsSync(targetPath), 'El archivo debe existir en la nueva ruta');
  assert.ok(!fs.existsSync(inboxFile), 'El archivo original se trasladó de forma limpia');

  // Verify audit log
  const auditLog = storage.readJson('audit_log.json');
  assert.equal(auditLog.length, 1);
  assert.equal(auditLog[0].id, moveRes.operationId);
  assert.equal(auditLog[0].type, 'RENAME_OR_MOVE');
  assert.equal(auditLog[0].canUndo, true);

  // 2. Undo operation
  const undoRes = safeFs.undoOperation(moveRes.operationId);
  assert.equal(undoRes.success, true);
  assert.ok(fs.existsSync(inboxFile), 'El archivo original debe haber retornado a su posición inicial');
  assert.ok(!fs.existsSync(targetPath), 'La ruta de destino se desocupó');

  const updatedLog = storage.readJson('audit_log.json');
  assert.equal(updatedLog[0].undone, true);

  // Cleanup
  fs.rmSync(tempDir, { recursive: true, force: true });
});
