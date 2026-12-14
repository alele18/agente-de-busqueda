import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { spawnSync } from 'child_process';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const testFiles = fs
  .readdirSync(__dirname)
  .filter(f => f.endsWith('.test.js'))
  .map(f => path.join(__dirname, f));

console.log(`\n======================================================`);
console.log(` EJECUTANDO PRUEBAS UNITARIAS Y DE INTEGRACIÓN (NODE) `);
console.log(` Total de suites encontradas: ${testFiles.length}`);
console.log(`======================================================\n`);

const res = spawnSync(process.execPath, ['--test', ...testFiles], {
  stdio: 'inherit'
});

process.exit(res.status || 0);
