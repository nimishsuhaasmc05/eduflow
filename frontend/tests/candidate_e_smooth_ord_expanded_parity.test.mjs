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
const MODELS_DIR = path.join(FRONTEND_DIR, 'public', 'models');
const BUNDLE_PATH = path.join(MODELS_DIR, 'candidate_e_smooth_ord_expanded_v1_bundle.json');
const FIXTURES_PATH = path.join(
  REPO_ROOT,
  'ml',
  'experiments',
  'candidate_e_expanded_112subj',
  'e_expanded_parity_fixtures.json'
);
const EFFNET_ONNX_PATH = path.join(MODELS_DIR, 'affectnet_enet_b0_dual.onnx');
const TARGETS = ['Engagement', 'Boredom', 'Confusion', 'Frustration'];

async function loadCandidateEExpandedService() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(
    os.tmpdir(),
    `eduflow_cande_exp_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`
  );
  const entrySrc = `
    export {
      CandidateEService,
      candidateEExpandedService,
      CANDIDATE_E_EXPANDED_BUNDLE_URL,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateEExpandedService.ts'))};
    export {
      cumulativeToSimplex,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateEService.ts'))};
    export {
      AffectNetService,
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

test('Candidate E smooth ordinal expanded bundle manifest, source_bundle_sha256, and abstention_thresholds', () => {
  assert.equal(fs.existsSync(BUNDLE_PATH), true, `Missing bundle at ${BUNDLE_PATH}`);
  assert.equal(fs.existsSync(FIXTURES_PATH), true, `Missing fixtures at ${FIXTURES_PATH}`);

  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf-8'));
  assert.equal(bundle.manifest?.shadow_only, true, 'Expected bundle.manifest.shadow_only === true');
  assert.match(String(bundle.manifest?.source_bundle_sha256 || ''), /^[a-f0-9]{64}$/);
  assert.ok(bundle.abstention_thresholds, 'Missing abstention_thresholds');
  for (const target of TARGETS) {
    assert.equal(typeof bundle.abstention_thresholds[target]?.cov_75_tau, 'number');
  }
});

test('Candidate E smooth ordinal expanded parity across all 7 fixtures, monotonicity, abstention, and lifecycle', async () => {
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf-8'));
  const fixturesData = JSON.parse(fs.readFileSync(FIXTURES_PATH, 'utf-8'));
  const mod = await loadCandidateEExpandedService();

  const svc = new mod.CandidateEService(mod.CANDIDATE_E_EXPANDED_BUNDLE_URL);
  assert.equal(svc.initializeFromBundle(bundle), true);

  assert.equal(fixturesData.fixtures.length, 7, 'Expected 7 fixtures in e_expanded_parity_fixtures.json');

  let maxProbAbsError = 0;
  let sumProbAbsError = 0;
  let probCount = 0;
  let maxScoreAbsError = 0;
  let sumScoreAbsError = 0;
  let scoreCount = 0;
  let uncertainAgreements = 0;
  let uncertainTotal = 0;

  // Verify bundle.reference_samples
  for (const sample of bundle.reference_samples) {
    const pred = svc.predictFromPooledVectors(sample.eff_pooled, sample.temporal_61, 50, 1_700_000_000_000);
    assert.equal(pred.status, 'SUCCESS');
    assert.equal(pred.shadowOnly, true);
    assert.equal(pred.calibration_status, 'ORDINAL_UNCERTAIN_SHADOW');
    for (const target of TARGETS) {
      const st = pred.states[target];
      const exp = sample.expected_probs[target];
      for (let c = 0; c < 4; c += 1) {
        const diff = Math.abs(st.probabilities[c] - exp[c]);
        if (diff > maxProbAbsError) maxProbAbsError = diff;
        sumProbAbsError += diff;
        probCount += 1;
        assert.ok(diff < 5e-5, `reference_sample ${target} c=${c} diff=${diff}`);
      }
    }
  }

  // Run all 7 fixtures
  for (const fx of fixturesData.fixtures) {
    svc.resetWindow();

    if (fx.expected_browser_status === 'NO_FACE') {
      for (let t = 0; t < fx.window_size; t += 1) {
        svc.pushFrame({
          embedding: null,
          mpFeatures: new Float32Array(12),
          faceDetected: false,
          timestampMs: 1_700_000_000_000 + t * 200,
        });
      }
      const pred = svc.inferWindow(1_700_000_010_000);
      assert.equal(pred.status, 'NO_FACE', `${fx.fixture_id} expected NO_FACE`);
      assert.equal(pred.uncertain_count, 4);
      for (const target of TARGETS) {
        if (pred.states[target].isUncertain === true) uncertainAgreements += 1;
        uncertainTotal += 1;
      }
      continue;
    }

    if (fx.expected_browser_status === 'INSUFFICIENT_DATA') {
      const emb = new Float32Array(1280).fill(0.01);
      const mp = new Float32Array(12).fill(0.2);
      for (let t = 0; t < fx.window_size; t += 1) {
        const valid = t < fx.valid_frames;
        svc.pushFrame({
          embedding: valid ? emb : null,
          mpFeatures: mp,
          faceDetected: valid,
          timestampMs: 1_700_000_000_000 + t * 200,
        });
      }
      const pred = svc.inferWindow(1_700_000_010_000);
      assert.equal(pred.status, 'INSUFFICIENT_DATA', `${fx.fixture_id} expected INSUFFICIENT_DATA`);
      assert.equal(pred.uncertain_count, 4);
      for (const target of TARGETS) {
        if (pred.states[target].isUncertain === true) uncertainAgreements += 1;
        uncertainTotal += 1;
      }
      continue;
    }

    const pred = svc.predictFromPooledVectors(
      fx.eff_pooled,
      fx.temporal_61,
      fx.valid_frames,
      1_700_000_010_000
    );
    assert.equal(pred.status, 'SUCCESS', `${fx.fixture_id} expected SUCCESS`);
    assert.equal(pred.shadowOnly, true);
    assert.equal(pred.calibration_status, 'ORDINAL_UNCERTAIN_SHADOW');

    for (const target of TARGETS) {
      const st = pred.states[target];
      const ref = fx.reference_json[target];

      // Monotonic cumulative thresholds
      assert.ok(st.cumulativeProbs[0] >= st.cumulativeProbs[1] - 1e-12);
      assert.ok(st.cumulativeProbs[1] >= st.cumulativeProbs[2] - 1e-12);

      // Simplex sum ~1.0
      const pSum = st.probabilities.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(pSum - 1.0) < 1e-5, `${fx.fixture_id} ${target} simplex sum=${pSum}`);

      // Abstention agreement
      assert.equal(st.isUncertain, ref.is_uncertain_cov75, `${fx.fixture_id} ${target} isUncertain mismatch`);
      uncertainAgreements += 1;
      uncertainTotal += 1;

      // Probability parity
      for (let c = 0; c < 4; c += 1) {
        const diff = Math.abs(st.probabilities[c] - ref.probabilities[c]);
        if (diff > maxProbAbsError) maxProbAbsError = diff;
        sumProbAbsError += diff;
        probCount += 1;
        assert.ok(diff < 5e-5, `${fx.fixture_id} ${target} c=${c} prob diff=${diff}`);
      }

      // Expected score parity
      const scoreDiff = Math.abs(st.expectedScore - ref.expected_score);
      if (scoreDiff > maxScoreAbsError) maxScoreAbsError = scoreDiff;
      sumScoreAbsError += scoreDiff;
      scoreCount += 1;
      assert.ok(scoreDiff < 5e-5, `${fx.fixture_id} ${target} expectedScore diff=${scoreDiff}`);
    }
  }

  assert.equal(uncertainAgreements, 28);
  assert.equal(uncertainTotal, 28);

  const meanProbAbsError = sumProbAbsError / probCount;
  const meanScoreAbsError = sumScoreAbsError / scoreCount;
  console.log(
    `[CandidateE Smooth Ord Expanded Parity] probs(${probCount}): max_abs_error=${maxProbAbsError.toExponential(3)}, mean_abs_error=${meanProbAbsError.toExponential(3)}; scores(${scoreCount}): max_abs_error=${maxScoreAbsError.toExponential(3)}, mean_abs_error=${meanScoreAbsError.toExponential(3)}; isUncertain=${uncertainAgreements}/${uncertainTotal}`
  );

  // NaN/Inf sanitization check via pushFrame + inferWindow
  svc.resetWindow();
  assert.equal(svc.getStatus(), 'INSUFFICIENT_DATA');
  const nanEmb = new Float32Array(1280).fill(0.02);
  nanEmb[0] = Number.NaN;
  nanEmb[100] = Number.POSITIVE_INFINITY;
  nanEmb[1279] = Number.NEGATIVE_INFINITY;
  const nanMp = new Float32Array(12).fill(0.1);
  nanMp[0] = Number.NaN;
  nanMp[5] = Number.POSITIVE_INFINITY;
  nanMp[11] = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < 15; i += 1) {
    svc.pushFrame({ embedding: nanEmb, mpFeatures: nanMp, faceDetected: true, timestampMs: 20_000 + i * 250 });
  }
  const nanPred = svc.inferWindow(23_750);
  assert.equal(nanPred.status, 'SUCCESS');
  for (const target of TARGETS) {
    for (let c = 0; c < 4; c += 1) {
      assert.equal(Number.isFinite(nanPred.states[target].probabilities[c]), true);
    }
    assert.equal(Number.isFinite(nanPred.states[target].expectedScore), true);
  }

  svc.resetWindow();
  assert.equal(svc.getStatus(), 'INSUFFICIENT_DATA');
  assert.equal(svc.inferWindow(30_000).status, 'NO_FACE');

  svc.dispose();
  assert.equal(svc.getStatus(), 'UNINITIALIZED');
});

test('End-to-end ImageNet NCHW -> ONNX EfficientNet-B0 -> Candidate E smooth ordinal expanded pipeline', async () => {
  assert.equal(fs.existsSync(EFFNET_ONNX_PATH), true, `Missing ${EFFNET_ONNX_PATH}`);
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf-8'));
  const mod = await loadCandidateEExpandedService();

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
  const session = await ort.InferenceSession.create(fs.readFileSync(EFFNET_ONNX_PATH), {
    executionProviders: ['cpu'],
  });
  const outputs = await session.run({ [session.inputNames[0]]: tensor });
  const emb = outputs.embedding.data;
  assert.equal(emb.length, 1280);

  const svc = new mod.CandidateEService(mod.CANDIDATE_E_EXPANDED_BUNDLE_URL);
  assert.equal(svc.initializeFromBundle(bundle), true);
  const mp = new Float32Array([0.32, 0, 0.12, 0, 0.16, 0, 1.5, 68.0, -0.5, 0, 1.0, 0]);
  for (let i = 0; i < 15; i += 1) {
    svc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 10_000 + i * 250 });
  }
  const pred = svc.inferWindow(13_750);
  assert.equal(pred.status, 'SUCCESS');
  assert.equal(pred.shadowOnly, true);
  assert.equal(pred.calibration_status, 'ORDINAL_UNCERTAIN_SHADOW');
  for (const target of TARGETS) {
    const st = pred.states[target];
    assert.ok(st.cumulativeProbs[0] >= st.cumulativeProbs[1] - 1e-12);
    assert.ok(st.cumulativeProbs[1] >= st.cumulativeProbs[2] - 1e-12);
  }
  tensor.dispose?.();
  await session.release();
  svc.dispose();
});
