import fs from 'fs';
import path from 'path';

const targetNodeModules = process.argv[2]
  ? path.resolve(process.argv[2])
  : path.resolve(process.cwd(), 'node_modules');

const onnxBackendFile = path.join(
  targetNodeModules,
  '@xenova',
  'transformers',
  'src',
  'backends',
  'onnx.js'
);

if (!fs.existsSync(onnxBackendFile)) {
  console.log(`[patch-onnx-fallback] Archivo no encontrado (omitido): ${onnxBackendFile}`);
  process.exit(0);
}

const patchedSource = `/**
 * @file Handler file for choosing the correct version of ONNX Runtime, based on the environment.
 * Patched for universal Windows laptop portability: tries onnxruntime-node first and
 * automatically falls back to onnxruntime-web (WASM) when native VC++ DLLs are absent.
 *
 * @module backends/onnx
 */

import * as ONNX_WEB from 'onnxruntime-web';

/** @type {import('onnxruntime-web')} The ONNX runtime module. */
export let ONNX;

export const executionProviders = [
    'wasm'
];

if (typeof process !== 'undefined' && process?.release?.name === 'node') {
    let loadedNodeBackend = null;
    try {
        const mod = await import('onnxruntime-node');
        const candidate = mod.default ?? mod;
        if (candidate && candidate.InferenceSession) {
            loadedNodeBackend = candidate;
        }
    } catch {
        loadedNodeBackend = null;
    }

    if (loadedNodeBackend) {
        ONNX = loadedNodeBackend;
        executionProviders.unshift('cpu');
    } else {
        ONNX = ONNX_WEB.default ?? ONNX_WEB;
        if (ONNX?.env?.wasm) {
            ONNX.env.wasm.numThreads = 1;
            ONNX.env.wasm.proxy = false;
        }
    }
} else {
    ONNX = ONNX_WEB.default ?? ONNX_WEB;
    const isIOS = typeof navigator !== 'undefined' && /iP(hone|od|ad).+16_4.+AppleWebKit/.test(navigator.userAgent);
    if (isIOS && ONNX?.env?.wasm) {
        ONNX.env.wasm.simd = false;
    }
}
`;

fs.writeFileSync(onnxBackendFile, patchedSource, 'utf-8');
console.log(`[patch-onnx-fallback] Fallback WASM aplicado en: ${onnxBackendFile}`);
