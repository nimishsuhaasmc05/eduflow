/**
 * Shared ONNX Runtime Web WASM configuration helper.
 *
 * Ensures both AffectNetService and CandidateBService configure
 * `ort.env.wasm.wasmPaths` and `numThreads` consistently in browser contexts,
 * with safe fallback handling if WASM environment configuration fails.
 */

import * as ort from 'onnxruntime-web';

let isConfigured = false;

export function configureOnnxWasm(serviceTag: string = 'ONNX'): boolean {
  if (typeof window === 'undefined') {
    return false;
  }
  if (isConfigured) {
    return true;
  }

  try {
    ort.env.wasm.wasmPaths = '/wasm/';
    // Single-threaded WASM avoids COOP/COEP SharedArrayBuffer requirements across browsers.
    ort.env.wasm.numThreads = 1;
    isConfigured = true;
    return true;
  } catch (err) {
    console.warn(`[EduFlow][${serviceTag}] Failed to configure ONNX WASM paths:`, err);
    return false;
  }
}

export function resetOnnxWasmConfigForTests(): void {
  isConfigured = false;
}
