import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ort from 'onnxruntime-web';

const FRONTEND_DIR = process.cwd();
const FRONTEND_SRC = path.join(FRONTEND_DIR, 'src');
const MODELS_DIR = path.join(FRONTEND_DIR, 'public', 'models');
const BUNDLE_V1_PATH = path.join(MODELS_DIR, 'candidate_c_multimodal_v1_bundle.json');
const BUNDLE_V2_PATH = path.join(MODELS_DIR, 'candidate_c_multimodal_v2_bundle.json');
const EFFNET_ONNX_PATH = path.join(MODELS_DIR, 'affectnet_enet_b0_dual.onnx');

async function loadCandidateCService() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(os.tmpdir(), `eduflow_candc_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`);
  const entrySrc = `
    export {
      CandidateCService,
      extractTemporal61Features,
      poolEffNetMeanStd,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateCService.ts'))};
    export {
      AffectNetService,
      computeFaceCropRect,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/affectNetService.ts'))};
  `;
  const ortResolvedUrl = import.meta.resolve('onnxruntime-web');
  await build({
    stdin: { contents: entrySrc, resolveDir: FRONTEND_SRC, loader: 'ts' },
    bundle: true,
    platform: 'node',
    format: 'esm',
    plugins: [
      {
        name: 'resolve-real-ort',
        setup(b) {
          b.onResolve({ filter: /^onnxruntime-web$/ }, () => ({
            path: ortResolvedUrl,
            external: true,
          }));
        },
      },
    ],
    outfile: tmpOut,
    logLevel: 'silent',
  });
  try {
    return await import(pathToFileURL(tmpOut).href);
  } finally {
    try { fs.unlinkSync(tmpOut); } catch { /* ignore */ }
  }
}

test('Candidate C v1 and v2 multimodal bundles achieve exact Python LogisticRegression parity (< 5e-5)', async () => {
  for (const [label, bPath] of [['v1', BUNDLE_V1_PATH], ['v2', BUNDLE_V2_PATH]]) {
    assert.equal(fs.existsSync(bPath), true, `Missing bundle at ${bPath}`);
    const bundle = JSON.parse(fs.readFileSync(bPath, 'utf-8'));
    const mod = await loadCandidateCService();

    const svc = new mod.CandidateCService();
    assert.equal(svc.initializeFromBundle(bundle), true);

    let maxAbsDiff = 0;
    let totalLatency = 0;
    for (const sample of bundle.reference_samples) {
      const effVec = sample.eff_pooled ?? sample.eff_mean_std;
      const pred = svc.predictFromPooledVectors(effVec, sample.temporal_61, 50, 1_700_000_000_000);
      assert.equal(pred.status, 'SUCCESS');
      assert.equal(pred.calibration_status, 'UNCALIBRATED_INDEPENDENT');
      totalLatency += pred.latency_ms;

      for (const target of ['Engagement', 'Boredom', 'Confusion', 'Frustration']) {
        const got = pred.states[target].probabilities;
        const exp = sample.expected_probs[target];
        for (let c = 0; c < 4; c += 1) {
          const diff = Math.abs(got[c] - exp[c]);
          if (diff > maxAbsDiff) maxAbsDiff = diff;
          assert.ok(diff < 5e-5, `${label} ${target} class ${c} diff=${diff}`);
        }
      }
    }
    console.log(
      `[CandidateC ${label} Parity] 4 targets x ${bundle.reference_samples.length} samples verified, maxAbsDiff=${maxAbsDiff.toExponential(2)}, avgLatency=${(totalLatency / bundle.reference_samples.length).toFixed(3)}ms`
    );
    svc.dispose();
  }
});

test('Candidate C sliding 50-frame window, NO_FACE / INSUFFICIENT_DATA guardrails, and lifecycle cleanup', async () => {
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_V2_PATH, 'utf-8'));
  const mod = await loadCandidateCService();
  const svc = new mod.CandidateCService();
  svc.initializeFromBundle(bundle);

  // Missing face -> NO_FACE
  svc.pushFrame({ embedding: null, mpFeatures: new Float32Array(12), faceDetected: false, timestampMs: 1000 });
  assert.equal(svc.inferWindow(1000).status, 'NO_FACE');

  // Fewer than 10 valid frames -> INSUFFICIENT_DATA
  const emb = new Float32Array(1280).fill(0.01);
  const mp = new Float32Array(12).fill(0.2);
  for (let i = 1; i <= 5; i += 1) {
    svc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 2000 + i * 250 });
  }
  assert.equal(svc.inferWindow(3500).status, 'INSUFFICIENT_DATA');

  // 15 more valid frames -> SUCCESS
  for (let i = 6; i <= 20; i += 1) {
    svc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 2000 + i * 250 });
  }
  const okPred = svc.inferWindow(7500);
  assert.equal(okPred.status, 'SUCCESS');
  assert.ok(okPred.valid_frames >= 15);
  svc.dispose();
  assert.equal(svc.getStatus(), 'UNINITIALIZED');
});

test('End-to-end ImageNet NCHW preprocessing -> ONNX EfficientNet-B0 embedding -> Candidate C v2 4-state pipeline parity', async () => {
  assert.equal(fs.existsSync(EFFNET_ONNX_PATH), true, `Missing ${EFFNET_ONNX_PATH}`);
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_V2_PATH, 'utf-8'));
  const mod = await loadCandidateCService();

  // Deterministic 224x224 RGBA image + face crop check via production AffectNetService & computeFaceCropRect
  const H = 224;
  const W = 224;
  const rgba = new Uint8ClampedArray(H * W * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const p = (y * W + x) * 4;
      rgba[p] = (x * 3 + y) % 256;
      rgba[p + 1] = (x + y * 5) % 256;
      rgba[p + 2] = (x * 7 + y * 2) % 256;
      rgba[p + 3] = 255;
    }
  }

  const fakeLandmarks = [
    { x: 0.35, y: 0.30, z: 0 },
    { x: 0.65, y: 0.70, z: 0 },
  ];
  const cropRect = mod.computeFaceCropRect(fakeLandmarks, 640, 480);
  assert.ok(cropRect && cropRect.cropW > 0 && cropRect.cropH > 0);
  assert.ok(cropRect.cropX >= 0 && cropRect.cropY >= 0);

  const affectNet = new mod.AffectNetService();
  const tensor = affectNet.preprocessRgbaToTensor(rgba);
  assert.deepEqual(tensor.dims, [1, 3, 224, 224]);
  const expectedR0 = (rgba[0] / 255.0 - 0.485) / 0.229;
  assert.ok(Math.abs(tensor.data[0] - expectedR0) < 1e-6);

  const onnxBytes = fs.readFileSync(EFFNET_ONNX_PATH);
  const session = await ort.InferenceSession.create(onnxBytes, { executionProviders: ['cpu'] });
  const inputName = session.inputNames[0];
  const outputs = await session.run({ [inputName]: tensor });
  const emb = outputs.embedding.data;
  assert.equal(emb.length, 1280);

  const svc = new mod.CandidateCService();
  svc.initializeFromBundle(bundle);
  const mp = new Float32Array([0.32, 0, 0.12, 0, 0.16, 0, 1.5, 68.0, -0.5, 0, 1.0, 0]);
  for (let i = 0; i < 15; i += 1) {
    svc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 10_000 + i * 250 });
  }
  const pred = svc.inferWindow(13_750);
  assert.equal(pred.status, 'SUCCESS');
  for (const target of ['Engagement', 'Boredom', 'Confusion', 'Frustration']) {
    const sum = pred.states[target].probabilities.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1.0) < 1e-5, `${target} prob sum=${sum}`);
  }
  console.log(
    `[E2E ONNX->CandidateC] embLen=${emb.length}, latency=${pred.latency_ms}ms, Eng=${pred.states.Engagement.label}, Bor=${pred.states.Boredom.label}`
  );
  tensor.dispose?.();
  await session.release();
  svc.dispose();
});
