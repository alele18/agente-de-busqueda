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

test('StorageManager: Respaldo completo fiel (v2) y migración/restauración íntegra SHA-256 a otra laptop', () => {
  const sourceRoot = path.join(os.tmpdir(), `test_mig_src_${Date.now()}`);
  const targetRoot = path.join(os.tmpdir(), `test_mig_dst_${Date.now()}`);

  const srcWs = path.join(sourceRoot, 'workspace');
  const srcData = path.join(sourceRoot, 'data');
  const dstWs = path.join(targetRoot, 'workspace_nueva_laptop');
  const dstData = path.join(targetRoot, 'data_nueva_laptop');

  fs.mkdirSync(path.join(srcWs, 'Proyectos', '2026'), { recursive: true });
  fs.mkdirSync(path.join(srcWs, 'Carpeta_Vacia'), { recursive: true });
  fs.writeFileSync(path.join(srcWs, 'Proyectos', '2026', 'plan_maestro.txt'), 'Plan maestro del proyecto 2026.', 'utf8');
  fs.writeFileSync(path.join(srcWs, 'pendiente_inbox.txt'), 'Archivo pendiente en bandeja de entrada.', 'utf8');

  const srcStorage = new StorageManager(srcData);
  srcStorage.writeJson('settings.json', {
    dataDir: srcData,
    theme: 'dark',
    localSemanticEnabled: false,
    geminiFallbackEnabled: true,
    geminiModel: 'gemini-4-hydrogen'
  });
  srcStorage.writeJson('summary_cache.json', {
    h_plan: { summary: 'Resumen cacheado del plan maestro.', engineLabel: 'IA Local (Offline)' }
  });
  srcStorage.writeJson('token_stats.json', {
    todayDate: '2026-12-16',
    todayTokens: 320,
    allTimeTokens: 1200,
    allTimeRequests: 3
  });
  srcStorage.writeJson('audit_log.json', [
    {
      id: 'op_mig_1',
      timestamp: '2026-12-16T10:00:00.000Z',
      type: 'RENAME_OR_MOVE',
      documentId: 'doc_1',
      sourcePath: 'C:\\OldPC\\a.txt',
      targetPath: path.join(srcWs, 'Proyectos', '2026', 'plan_maestro.txt'),
      reason: 'Organizado',
      canUndo: true,
      undone: false
    }
  ]);

  try {
    // 1. Exportar respaldo completo desde Laptop A
    const backup = srcStorage.exportBackup({ workspaceDir: srcWs });
    assert.equal(backup.backupType, 'full-system');
    assert.equal(backup.archivedFilesCount, 2);
    assert.ok(backup.foldersCount >= 2);

    // 2. Restaurar / migrar el .zip en Laptop B (completamente limpia)
    const dstStorage = new StorageManager(dstData);
    const report = dstStorage.restoreBackup(backup.path, { workspaceDir: dstWs });

    assert.equal(report.success, true);
    assert.equal(report.backupVersion, '2.0.0');
    assert.equal(report.restoredFilesCount, 2);
    assert.equal(report.verifiedChecksumsCount, 2);
    assert.equal(report.checksumMismatches.length, 0);
    assert.equal(report.restoredTheme, 'dark');

    // Verificar copia fiel de archivos, subcarpetas y carpeta vacía
    assert.equal(
      fs.readFileSync(path.join(dstWs, 'Proyectos', '2026', 'plan_maestro.txt'), 'utf8'),
      'Plan maestro del proyecto 2026.'
    );
    assert.equal(
      fs.readFileSync(path.join(dstWs, 'pendiente_inbox.txt'), 'utf8'),
      'Archivo pendiente en bandeja de entrada.'
    );
    assert.ok(fs.existsSync(path.join(dstWs, 'Carpeta_Vacia')), 'Debe restaurar incluso carpetas vacías');

    // Verificar restauración de estado y remapeo de dataDir a la nueva laptop
    const dstSettings = dstStorage.readJson('settings.json', {});
    assert.equal(dstSettings.dataDir, dstData);
    assert.equal(dstSettings.theme, 'dark');
    assert.equal(dstSettings.localSemanticEnabled, false);
    assert.equal(dstStorage.readJson('token_stats.json', {}).allTimeTokens, 1200);
    assert.ok(dstStorage.readJson('summary_cache.json', {}).h_plan);
    assert.equal(dstStorage.readJson('audit_log.json', []).length, 1);
  } finally {
    fs.rmSync(sourceRoot, { recursive: true, force: true });
    fs.rmSync(targetRoot, { recursive: true, force: true });
  }
});
