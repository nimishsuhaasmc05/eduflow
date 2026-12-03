import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as ort from 'onnxruntime-web';

const FRONTEND_DIR = process.cwd();
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');
const FRONTEND_SRC = path.join(FRONTEND_DIR, 'src');
const MODELS_DIR = path.join(FRONTEND_DIR, 'public', 'models');
const BUNDLE_PATH = path.join(MODELS_DIR, 'candidate_c_v2a_expanded_v1_bundle.json');
const FIXTURES_PATH = path.join(
  REPO_ROOT,
  'ml',
  'experiments',
  'candidate_c_v2a_expanded_112subj',
  'c_v2a_expanded_parity_fixtures.json'
);
const EFFNET_ONNX_PATH = path.join(MODELS_DIR, 'affectnet_enet_b0_dual.onnx');
const TARGETS = ['Engagement', 'Boredom', 'Confusion', 'Frustration'];

async function loadCandidateCExpandedService() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(
    os.tmpdir(),
    `eduflow_candc_exp_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`
  );
  const entrySrc = `
    export {
      CandidateCService,
      candidateCExpandedService,
      CANDIDATE_C_EXPANDED_BUNDLE_URL,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateCExpandedService.ts'))};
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

function parseNonFiniteValue(val) {
  if (val === 'NaN') return Number.NaN;
  if (val === 'Infinity') return Number.POSITIVE_INFINITY;
  if (val === '-Infinity') return Number.NEGATIVE_INFINITY;
  return Number(val);
}

test('Candidate C v2a expanded bundle SHA-256 checksum and shadow_only manifest', () => {
  assert.equal(fs.existsSync(BUNDLE_PATH), true, `Missing bundle at ${BUNDLE_PATH}`);
  assert.equal(fs.existsSync(FIXTURES_PATH), true, `Missing fixtures at ${FIXTURES_PATH}`);

  const bundleBytes = fs.readFileSync(BUNDLE_PATH);
  const actualSha256 = crypto.createHash('sha256').update(bundleBytes).digest('hex');
  const bundle = JSON.parse(bundleBytes.toString('utf-8'));
  const fixturesData = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf-8'));

  assert.equal(
    actualSha256,
    fixturesData.bundle_file_sha256,
    `Bundle SHA-256 mismatch: got ${actualSha256}, expected ${fixturesData.bundle_file_sha256}`
  );
  assert.equal(bundle.manifest?.shadow_only, true, 'Expected bundle.manifest.shadow_only === true');
});

test('Candidate C v2a expanded parity across all held-out test fixtures, edge cases, and NaN/Inf sanitization', async () => {
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf-8'));
  const fixturesData = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf-8'));
  const mod = await loadCandidateCExpandedService();

  const svc = new mod.CandidateCService(mod.CANDIDATE_C_EXPANDED_BUNDLE_URL);
  assert.equal(svc.initializeFromBundle(bundle), true);

  let maxAbsError = 0;
  let sumAbsError = 0;
  let probCount = 0;

  // 1. Check bundle.reference_samples via predictFromPooledVectors
  for (const sample of bundle.reference_samples) {
    const pred = svc.predictFromPooledVectors(sample.eff_pooled, sample.temporal_61, 50, 1_700_000_000_000);
    assert.equal(pred.status, 'SUCCESS');
    assert.equal(pred.calibration_status, 'UNCALIBRATED_INDEPENDENT');
    for (const target of TARGETS) {
      const got = pred.states[target].probabilities;
      const exp = sample.expected_probs[target];
      for (let c = 0; c < 4; c += 1) {
        const diff = Math.abs(got[c] - exp[c]);
        if (diff > maxAbsError) maxAbsError = diff;
        sumAbsError += diff;
        probCount += 1;
        assert.ok(diff < 5e-5, `reference_sample ${target} c=${c} diff=${diff}`);
      }
    }
  }

  // 2. Run all fixtures from c_v2a_expanded_parity_fixtures.json
  for (const fx of fixturesData.fixtures) {
    svc.resetWindow();

    if (fx.expected_browser_status === 'NO_FACE') {
      for (let t = 0; t < fx.X_eff_seq.length; t += 1) {
        svc.pushFrame({
          embedding: fx.eff_mask[t] ? new Float32Array(fx.X_eff_seq[t]) : null,
          mpFeatures: new Float32Array(fx.X_kin_seq[t]),
          faceDetected: Boolean(fx.eff_mask[t]),
          timestampMs: 1_700_000_000_000 + t * 200,
        });
      }
      const pred = svc.inferWindow(1_700_000_010_000);
      assert.equal(pred.status, 'NO_FACE', `${fx.fixture_id} expected NO_FACE`);
      continue;
    }

    if (fx.expected_browser_status === 'INSUFFICIENT_DATA') {
      for (let t = 0; t < fx.X_eff_seq.length; t += 1) {
        svc.pushFrame({
          embedding: fx.eff_mask[t] ? new Float32Array(fx.X_eff_seq[t]) : null,
          mpFeatures: new Float32Array(fx.X_kin_seq[t]),
          faceDetected: Boolean(fx.eff_mask[t]),
          timestampMs: 1_700_000_000_000 + t * 200,
        });
      }
      const pred = svc.inferWindow(1_700_000_010_000);
      assert.equal(pred.status, 'INSUFFICIENT_DATA', `${fx.fixture_id} expected INSUFFICIENT_DATA`);
      continue;
    }

    if (fx.kind === 'edge_nonfinite_sanitization') {
      const pooledPred = svc.predictFromPooledVectors(
        fx.reference_eff_pooled,
        fx.reference_temporal_61,
        fx.valid_frames,
        1_700_000_010_000
      );
      assert.equal(pooledPred.status, 'SUCCESS');
      for (const target of TARGETS) {
        const gotPool = pooledPred.states[target].probabilities;
        const exp = fx.reference_probs[target];
        for (let c = 0; c < 4; c += 1) {
          const diffPool = Math.abs(gotPool[c] - exp[c]);
          if (diffPool > maxAbsError) maxAbsError = diffPool;
          sumAbsError += diffPool;
          probCount += 1;
          assert.ok(diffPool < 5e-5, `${fx.fixture_id} pooled ${target} c=${c} diff=${diffPool}`);
        }
      }

      const effSeq = fx.X_eff_seq.map((row) => new Float32Array(row));
      const kinSeq = fx.X_kin_seq.map((row) => new Float32Array(row));
      for (const inj of fx.nonfinite_injections || []) {
        const val = parseNonFiniteValue(inj.value);
        if (inj.stream === 'eff') {
          effSeq[inj.frame][inj.channel] = val;
        } else if (inj.stream === 'kin') {
          kinSeq[inj.frame][inj.channel] = val;
        }
      }
      for (let t = 0; t < effSeq.length; t += 1) {
        svc.pushFrame({
          embedding: fx.eff_mask[t] ? effSeq[t] : null,
          mpFeatures: kinSeq[t],
          faceDetected: Boolean(fx.eff_mask[t]),
          timestampMs: 1_700_000_000_000 + t * 200,
        });
      }
      const sanPred = svc.inferWindow(1_700_000_010_000);
      assert.equal(sanPred.status, 'SUCCESS', `${fx.fixture_id} sanitized inferWindow expected SUCCESS`);
      assert.equal(sanPred.valid_frames, fx.valid_frames);
      for (const target of TARGETS) {
        const st = sanPred.states[target];
        let pSum = 0;
        for (let c = 0; c < 4; c += 1) {
          assert.equal(Number.isFinite(st.probabilities[c]), true, `${fx.fixture_id} sanitized ${target} c=${c} not finite`);
          pSum += st.probabilities[c];
        }
        assert.ok(Math.abs(pSum - 1.0) < 1e-5, `${fx.fixture_id} sanitized ${target} prob sum=${pSum}`);
        assert.equal(Number.isFinite(st.expectedScore), true);
        assert.equal(Number.isFinite(st.confidence), true);
      }
      continue;
    }

    // Real held-out expanded_test sequences: verify both inferWindow and predictFromPooledVectors
    for (let t = 0; t < fx.X_eff_seq.length; t += 1) {
      svc.pushFrame({
        embedding: fx.eff_mask[t] ? new Float32Array(fx.X_eff_seq[t]) : null,
        mpFeatures: new Float32Array(fx.X_kin_seq[t]),
        faceDetected: Boolean(fx.eff_mask[t]),
        timestampMs: 1_700_000_000_000 + t * 200,
      });
    }
    const winPred = svc.inferWindow(1_700_000_010_000);
    assert.equal(winPred.status, 'SUCCESS', `${fx.fixture_id} inferWindow expected SUCCESS`);
    assert.equal(winPred.valid_frames, fx.valid_frames, `${fx.fixture_id} valid_frames mismatch`);

    const pooledPred = svc.predictFromPooledVectors(
      fx.reference_eff_pooled,
      fx.reference_temporal_61,
      fx.valid_frames,
      1_700_000_010_000
    );
    assert.equal(pooledPred.status, 'SUCCESS');

    for (const target of TARGETS) {
      const gotWin = winPred.states[target].probabilities;
      const gotPool = pooledPred.states[target].probabilities;
      const exp = fx.reference_probs[target];
      for (let c = 0; c < 4; c += 1) {
        assert.equal(Number.isFinite(gotWin[c]), true, `${fx.fixture_id} ${target} c=${c} not finite`);
        const diffWin = Math.abs(gotWin[c] - exp[c]);
        const diffPool = Math.abs(gotPool[c] - exp[c]);
        if (diffWin > maxAbsError) maxAbsError = diffWin;
        if (diffPool > maxAbsError) maxAbsError = diffPool;
        sumAbsError += diffWin + diffPool;
        probCount += 2;
        assert.ok(diffWin < 5e-5, `${fx.fixture_id} inferWindow ${target} c=${c} diff=${diffWin}`);
        assert.ok(diffPool < 5e-5, `${fx.fixture_id} pooled ${target} c=${c} diff=${diffPool}`);
      }
    }
  }

  const meanAbsError = sumAbsError / probCount;
  console.log(
    `[CandidateC v2a Expanded Parity] ${probCount} prob comparisons verified, max_abs_error=${maxAbsError.toExponential(3)}, mean_abs_error=${meanAbsError.toExponential(3)}`
  );

  // 3. resetWindow() and dispose() lifecycle checks
  svc.resetWindow();
  assert.equal(svc.getStatus(), 'INSUFFICIENT_DATA');
  assert.equal(svc.inferWindow(1_700_000_020_000).status, 'NO_FACE');

  svc.dispose();
  assert.equal(svc.getStatus(), 'UNINITIALIZED');
});

test('End-to-end ImageNet NCHW -> ONNX EfficientNet-B0 -> Candidate C v2a expanded pipeline', async () => {
  assert.equal(fs.existsSync(EFFNET_ONNX_PATH), true, `Missing ${EFFNET_ONNX_PATH}`);
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf-8'));
  const mod = await loadCandidateCExpandedService();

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
  assert.deepEqual(tensor.dims, [1, 3, 224, 224]);

  const session = await ort.InferenceSession.create(fs.readFileSync(EFFNET_ONNX_PATH), {
    executionProviders: ['cpu'],
  });
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  const emb = outputs.embedding.data;
  assert.equal(emb.length, 1280);

  const svc = new mod.CandidateCService(mod.CANDIDATE_C_EXPANDED_BUNDLE_URL);
  assert.equal(svc.initializeFromBundle(bundle), true);
  const mp = new Float32Array([0.32, 0, 0.12, 0, 0.16, 0, 1.5, 68.0, -0.5, 0, 1.0, 0]);
  for (let i = 0; i < 15; i += 1) {
    svc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 10_000 + i * 250 });
  }
  const pred = svc.inferWindow(13_750);
  assert.equal(pred.status, 'SUCCESS');
  for (const target of TARGETS) {
    const sum = pred.states[target].probabilities.reduce((a, b) => a + b, 0);
    assert.ok(Math.abs(sum - 1.0) < 1e-5, `${target} prob sum=${sum}`);
  }
  tensor.dispose?.();
  await session.release();
  svc.dispose();
});
