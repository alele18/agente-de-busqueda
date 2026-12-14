import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import os from 'os';
import { execSync } from 'child_process';
import { StorageManager } from '../server/storage.js';

test('StorageManager: Crea e inicializa directorio persistente independiente', () => {
  const tempDir = path.join(os.tmpdir(), `test_storage_${Date.now()}`);
  const storage = new StorageManager(tempDir);

  assert.equal(storage.getDataDirPath(), tempDir);
  assert.ok(fs.existsSync(tempDir));
  assert.ok(fs.existsSync(path.join(tempDir, 'settings.json')));
  assert.ok(fs.existsSync(path.join(tempDir, 'audit_log.json')));

  // Cleanup
  fs.rmSync(tempDir, { recursive: true, force: true });
});

test('StorageManager: Exporta respaldo ZIP comprimido con archivos e historial y listado CSV', () => {
  const tempDir = path.join(os.tmpdir(), `test_backup_${Date.now()}`);
  const tempWorkspace = path.join(tempDir, 'workspace');
  const folderDir = path.join(tempWorkspace, 'Apuntes_USM');
  fs.mkdirSync(folderDir, { recursive: true });
  const docFilePath = path.join(folderDir, 'Apuntes_USM.txt');
  fs.writeFileSync(docFilePath, 'Resumen de sistemas operativos y redes.', 'utf-8');

  const storage = new StorageManager(path.join(tempDir, 'data'));

  const sampleDoc = {
    id: 'doc_test1',
    originalName: 'Apuntes_USM.txt',
    normalizedName: '2026-03-01_Materias_Apuntes_USM.txt',
    folder: 'Apuntes_USM',
    path: docFilePath,
    size: 2048,
    modifiedAt: '2026-03-01T10:00:00.000Z',
    hash: 'a1b2c3d4e5f6'
  };
  storage.writeJson('documents.json', [sampleDoc]);
  storage.writeJson('audit_log.json', [
    {
      id: 'op_1',
      timestamp: '2026-03-01T10:05:00.000Z',
      type: 'RENAME_OR_MOVE',
      documentId: 'doc_test1',
      sourcePath: 'C:\\Inbox\\Apuntes_USM.txt',
      targetPath: docFilePath,
      reason: 'Clasificación asistida por IA',
      canUndo: true,
      undone: false
    }
  ]);

  // Backup ZIP
  const backup = storage.exportBackup({ workspaceDir: tempWorkspace });
  assert.ok(backup.fileName.startsWith('backup_gestor_'));
  assert.ok(backup.fileName.endsWith('.zip'));
  assert.ok(fs.existsSync(backup.path));
  assert.equal(backup.documentCount, 1);
  assert.equal(backup.archivedFilesCount, 1);
  assert.equal(backup.historyCount, 1);
  assert.ok(backup.zipSizeBytes > 0);

  if (process.platform === 'win32') {
    const extractDir = path.join(tempDir, 'extracted');
    execSync(
      `powershell -NoProfile -Command "$ProgressPreference = 'SilentlyContinue'; Expand-Archive -LiteralPath '${backup.path}' -DestinationPath '${extractDir}' -Force"`
    );
    assert.ok(fs.existsSync(path.join(extractDir, 'archivos', 'Carpetas', 'Apuntes_USM', 'Apuntes_USM.txt')));
    assert.ok(fs.existsSync(path.join(extractDir, 'datos', 'audit_log.json')));
    assert.ok(fs.existsSync(path.join(extractDir, 'datos', 'documents.json')));
    assert.ok(fs.existsSync(path.join(extractDir, 'datos', 'historial_movimientos.csv')));
    assert.equal(
      fs.readFileSync(path.join(extractDir, 'archivos', 'Carpetas', 'Apuntes_USM', 'Apuntes_USM.txt'), 'utf-8'),
      'Resumen de sistemas operativos y redes.'
    );
  }

  // CSV
  const csv = storage.exportCsv();
  assert.ok(csv.includes('Nombre Original'));
  assert.ok(csv.includes('Apuntes_USM.txt'));
  assert.ok(csv.includes('Apuntes_USM'));

  // Cleanup
  fs.rmSync(tempDir, { recursive: true, force: true });
});
