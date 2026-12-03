import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ort from 'onnxruntime-web';

const FRONTEND_DIR = process.cwd();
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');
const FRONTEND_SRC = path.join(FRONTEND_DIR, 'src');
const BUNDLE_E_PATH = path.join(FRONTEND_DIR, 'public', 'models', 'candidate_e_ordinal_v1_bundle.json');
const EFFNET_ONNX_PATH = path.join(FRONTEND_DIR, 'public', 'models', 'affectnet_enet_b0_dual.onnx');
const MANIFEST_CSV_PATH = path.join(REPO_ROOT, 'ml', 'experiments', 'candidate_e_ordinal_uncertainty', 'verified_dataset_manifest.csv');

async function loadCandidateEService() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(os.tmpdir(), `eduflow_cande_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`);
  const entrySrc = `
    export {
      CandidateEService,
      cumulativeToSimplex,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateEService.ts'))};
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

test('Verified dataset manifest integrity and strict subject-disjoint partitions', () => {
  assert.equal(fs.existsSync(MANIFEST_CSV_PATH), true, `Missing manifest at ${MANIFEST_CSV_PATH}`);
  const lines = fs.readFileSync(MANIFEST_CSV_PATH, 'utf-8').trim().split(/\r?\n/);
  assert.equal(lines.length - 1, 3633, `Expected 3633 data rows, got ${lines.length - 1}`);

  const header = lines[0].split(',');
  const subjIdx = header.indexOf('subject_id');
  const partIdx = header.indexOf('partition');
  const crossDupIdx = header.indexOf('cross_subject_duplicate');

  const byPart = { train: new Set(), val: new Set(), test: new Set() };
  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',');
    const sid = cols[subjIdx];
    const part = cols[partIdx];
    assert.ok(part in byPart, `Unexpected partition ${part}`);
    byPart[part].add(sid);
    assert.equal(cols[crossDupIdx], 'False', `Cross-subject duplicate at row ${i}`);
  }

  for (const a of byPart.train) {
    assert.equal(byPart.val.has(a), false, `Train-Val subject overlap: ${a}`);
    assert.equal(byPart.test.has(a), false, `Train-Test subject overlap: ${a}`);
  }
  for (const b of byPart.val) {
    assert.equal(byPart.test.has(b), false, `Val-Test subject overlap: ${b}`);
  }
  assert.equal(byPart.train.size + byPart.val.size + byPart.test.size, 46);
});

test('Candidate E ordinal bundle achieves exact Python parity (< 5e-5) and monotonic cumulative thresholds', async () => {
  assert.equal(fs.existsSync(BUNDLE_E_PATH), true, `Missing bundle at ${BUNDLE_E_PATH}`);
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_E_PATH, 'utf-8'));
  const mod = await loadCandidateEService();

  // Direct cumulativeToSimplex monotonicity check even when raw threshold probabilities cross
  const crossed = mod.cumulativeToSimplex([0.40, 0.55, 0.60]);
  assert.ok(crossed.cumulativeProbs[0] >= crossed.cumulativeProbs[1]);
  assert.ok(crossed.cumulativeProbs[1] >= crossed.cumulativeProbs[2]);
  const s = crossed.probabilities.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(s - 1.0) < 1e-6);

  const svc = new mod.CandidateEService();
  assert.equal(svc.initializeFromBundle(bundle), true);

  let maxAbsDiff = 0;
  for (const sample of bundle.reference_samples) {
    const pred = svc.predictFromPooledVectors(sample.eff_pooled, sample.temporal_61, 50, 1_700_000_000_000);
    assert.equal(pred.status, 'SUCCESS');
    assert.equal(pred.shadowOnly, true);
    assert.equal(pred.calibration_status, 'ORDINAL_UNCERTAIN_SHADOW');

    for (const target of ['Engagement', 'Boredom', 'Confusion', 'Frustration']) {
      const st = pred.states[target];
      assert.ok(st.cumulativeProbs[0] >= st.cumulativeProbs[1] - 1e-12);
      assert.ok(st.cumulativeProbs[1] >= st.cumulativeProbs[2] - 1e-12);
      assert.equal(st.isUncertain, st.confidence < st.abstentionThreshold);
      const exp = sample.expected_probs[target];
      for (let c = 0; c < 4; c += 1) {
        const diff = Math.abs(st.probabilities[c] - exp[c]);
        if (diff > maxAbsDiff) maxAbsDiff = diff;
        assert.ok(diff < 5e-5, `${target} class ${c} diff=${diff}`);
      }
    }
  }
  console.log(`[CandidateE Parity] 4 targets x ${bundle.reference_samples.length} samples verified, maxAbsDiff=${maxAbsDiff.toExponential(2)}`);
  svc.dispose();
});

test('Candidate E handles NO_FACE, INSUFFICIENT_DATA, invalid bundle ERROR, and dispose() cleanly', async () => {
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_E_PATH, 'utf-8'));
  const mod = await loadCandidateEService();
  const svc = new mod.CandidateEService();

  assert.equal(svc.initializeFromBundle(null), false);
  assert.equal(svc.getStatus(), 'ERROR');

  assert.equal(svc.initializeFromBundle(bundle), true);
  svc.pushFrame({ embedding: null, mpFeatures: new Float32Array(12), faceDetected: false, timestampMs: 1000 });
  assert.equal(svc.inferWindow(1000).status, 'NO_FACE');

  const emb = new Float32Array(1280).fill(0.01);
  const mp = new Float32Array(12).fill(0.2);
  for (let i = 1; i <= 5; i += 1) {
    svc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 2000 + i * 250 });
  }
  assert.equal(svc.inferWindow(3500).status, 'INSUFFICIENT_DATA');

  for (let i = 6; i <= 20; i += 1) {
    svc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 2000 + i * 250 });
  }
  const ok = svc.inferWindow(7500);
  assert.equal(ok.status, 'SUCCESS');
  assert.equal(ok.shadowOnly, true);

  svc.dispose();
  assert.equal(svc.getStatus(), 'UNINITIALIZED');
});

test('End-to-end ImageNet NCHW preprocessing -> ONNX EfficientNet-B0 -> Candidate E ordinal + uncertainty pipeline', async () => {
  assert.equal(fs.existsSync(EFFNET_ONNX_PATH), true, `Missing ${EFFNET_ONNX_PATH}`);
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_E_PATH, 'utf-8'));
  const mod = await loadCandidateEService();

  const rgba = new Uint8ClampedArray(224 * 224 * 4);
  for (let y = 0; y < 224; y += 1) {
    for (let x = 0; x < 224; x += 1) {
      const p = (y * 224 + x) * 4;
      rgba[p] = (x * 3 + y) % 256;
      rgba[p + 1] = (x + y * 5) % 256;
      rgba[p + 2] = (x * 7 + y * 2) % 256;
      rgba[p + 3] = 255;
    }
  }
  const affectNet = new mod.AffectNetService();
  const tensor = affectNet.preprocessRgbaToTensor(rgba);
  const session = await ort.InferenceSession.create(fs.readFileSync(EFFNET_ONNX_PATH), { executionProviders: ['cpu'] });
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  const emb = outputs.embedding.data;
  assert.equal(emb.length, 1280);

  const svc = new mod.CandidateEService();
  svc.initializeFromBundle(bundle);
  const mp = new Float32Array([0.32, 0, 0.12, 0, 0.16, 0, 1.5, 68.0, -0.5, 0, 1.0, 0]);
  for (let i = 0; i < 15; i += 1) {
    svc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 10_000 + i * 250 });
  }
  const pred = svc.inferWindow(13_750);
  assert.equal(pred.status, 'SUCCESS');
  assert.equal(pred.shadowOnly, true);
  assert.equal(pred.calibration_status, 'ORDINAL_UNCERTAIN_SHADOW');
  for (const target of ['Engagement', 'Boredom', 'Confusion', 'Frustration']) {
    const st = pred.states[target];
    assert.ok(st.cumulativeProbs[0] >= st.cumulativeProbs[1] - 1e-12);
    assert.ok(st.cumulativeProbs[1] >= st.cumulativeProbs[2] - 1e-12);
  }
  tensor.dispose?.();
  await session.release();
  svc.dispose();
});
