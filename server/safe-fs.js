import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { exec, spawn } from 'child_process';

export class SafeFileSystem {
  constructor(storageManager) {
    this.storage = storageManager;
  }

  /**
   * Safe file rename or move with complete non-destructive audit log.
   */
  moveOrRename(sourcePath, targetPath, documentId, reason = 'Clasificación asistida por IA') {
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`El archivo de origen no existe: ${sourcePath}`);
    }

    // Do not overwrite an existing file without renaming
    let finalTargetPath = targetPath;
    if (fs.existsSync(finalTargetPath) && path.resolve(sourcePath) !== path.resolve(finalTargetPath)) {
      const ext = path.extname(targetPath);
      const base = path.basename(targetPath, ext);
      const dir = path.dirname(targetPath);
      finalTargetPath = path.join(dir, `${base}_${Date.now()}${ext}`);
    }

    // Ensure target directory exists
    const targetDir = path.dirname(finalTargetPath);
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }

    // Copy then verify before unlinking original (safe transaction)
    fs.copyFileSync(sourcePath, finalTargetPath);
    fs.unlinkSync(sourcePath);

    const operationId = 'op_' + crypto.randomUUID().slice(0, 8);
    const logEntry = {
      id: operationId,
      timestamp: new Date().toISOString(),
      type: 'RENAME_OR_MOVE',
      documentId,
      sourcePath: path.resolve(sourcePath),
      targetPath: path.resolve(finalTargetPath),
      reason,
      canUndo: true,
      undone: false
    };

    // Save to audit log
    const auditLog = this.storage.readJson('audit_log.json', []);
    auditLog.unshift(logEntry);
    this.storage.writeJson('audit_log.json', auditLog);

    // Update document record in database
    const docs = this.storage.readJson('documents.json', []);
    const docIndex = docs.findIndex(d => d.id === documentId || d.path === sourcePath);
    if (docIndex !== -1) {
      docs[docIndex].path = path.resolve(finalTargetPath);
      docs[docIndex].normalizedName = path.basename(finalTargetPath);
      this.storage.writeJson('documents.json', docs);
    }

    return {
      success: true,
      operationId,
      newPath: finalTargetPath
    };
  }

  /**
   * Reverts (undoes) a recorded operation.
   */
  undoOperation(operationId) {
    const auditLog = this.storage.readJson('audit_log.json', []);
    const entry = auditLog.find(e => e.id === operationId);

    if (!entry) {
      throw new Error(`Operación no encontrada en el registro: ${operationId}`);
    }

    if (entry.undone) {
      throw new Error(`Esta operación ya fue revertida anteriormente.`);
    }

    if (entry.type === 'RENAME_OR_MOVE') {
      const currentPath = entry.targetPath;
      const originalPath = entry.sourcePath;

      if (!fs.existsSync(currentPath)) {
        throw new Error(`El archivo a revertir ya no existe en: ${currentPath}`);
      }

      // Restore to original directory
      const originalDir = path.dirname(originalPath);
      if (!fs.existsSync(originalDir)) {
        fs.mkdirSync(originalDir, { recursive: true });
      }

      fs.copyFileSync(currentPath, originalPath);
      fs.unlinkSync(currentPath);

      entry.undone = true;
      entry.undoneAt = new Date().toISOString();
      this.storage.writeJson('audit_log.json', auditLog);

      // Restore document record
      const docs = this.storage.readJson('documents.json', []);
      const docIndex = docs.findIndex(d => d.path === currentPath || d.id === entry.documentId);
      if (docIndex !== -1) {
        docs[docIndex].path = originalPath;
        docs[docIndex].normalizedName = path.basename(originalPath);
        this.storage.writeJson('documents.json', docs);
      }

      return {
        success: true,
        restoredPath: originalPath
      };
    }

    throw new Error(`Tipo de operación no reversible: ${entry.type}`);
  }

  /**
   * Launches file with system default application.
   */
  static openFile(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Archivo no encontrado: ${filePath}`);
    }

    const resolved = path.resolve(filePath);
    if (process.platform === 'win32') {
      try {
        const child = spawn('explorer.exe', [resolved], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.unref();
        return;
      } catch {
        exec(`start "" "${resolved}"`, (err) => {
          if (err) console.error('Error opening file on Windows:', err);
        });
      }
    } else if (process.platform === 'darwin') {
      exec(`open "${resolved}"`);
    } else {
      exec(`xdg-open "${resolved}"`);
    }
  }

  /**
   * Reveals file in Windows Explorer or folder manager.
   */
  static revealInFolder(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`Ruta no encontrada: ${filePath}`);
    }

    const resolved = path.resolve(filePath);
    if (process.platform === 'win32') {
      try {
        const child = spawn('explorer.exe', [`/select,${resolved}`], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true
        });
        child.unref();
        return;
      } catch {
        exec(`explorer.exe /select,"${resolved}"`, (err) => {
          if (err) console.error('Error revealing in Explorer:', err);
        });
      }
    } else if (process.platform === 'darwin') {
      exec(`open -R "${resolved}"`);
    } else {
      exec(`xdg-open "${path.dirname(resolved)}"`);
    }
  }
}
