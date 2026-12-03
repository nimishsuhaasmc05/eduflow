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

const DUAL_MODEL_PATH = path.join(MODELS_DIR, 'affectnet_enet_b0_dual.onnx');
const CAND_B_MODEL_PATH = path.join(MODELS_DIR, 'candidate_b_g_raw.onnx');
const CAND_B_CONFIG_PATH = path.join(MODELS_DIR, 'candidate_b_g_raw_config.json');

async function loadBundledServices() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(os.tmpdir(), `eduflow_candb_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`);

  const entrySrc = `
    export {
      CandidateBService,
      createKinematicTrackerState,
      extractMediaPipeKinematicFeatures,
      CANDIDATE_B_MP_FEATURE_NAMES,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateBService.ts'))};
    export { AffectNetService } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/affectNetService.ts'))};
  `;

  const ortResolvedUrl = import.meta.resolve('onnxruntime-web');

  await build({
    stdin: { contents: entrySrc, resolveDir: FRONTEND_SRC, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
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
  });

  const mod = await import(pathToFileURL(tmpOut).href);
  return { mod, tmpOut };
}

test('Real ONNX End-to-End: dual-backbone + Candidate B inference, Platt calibration, masking, and fallbacks', async (t) => {
  const { mod, tmpOut } = await loadBundledServices();
  t.after(() => {
    try {
      fs.unlinkSync(tmpOut);
    } catch {}
  });

  const {
    CandidateBService,
    AffectNetService,
    createKinematicTrackerState,
    extractMediaPipeKinematicFeatures,
    CANDIDATE_B_MP_FEATURE_NAMES,
  } = mod;

  const config = JSON.parse(fs.readFileSync(CAND_B_CONFIG_PATH, 'utf-8'));
  assert.equal(config.model_status, 'RESEARCH_CANDIDATE');
  assert.deepEqual(config.mp_feature_names, CANDIDATE_B_MP_FEATURE_NAMES);

  // 1. Load real affectnet_enet_b0_dual.onnx and run real inference on [1, 3, 224, 224]
  const dualSession = await ort.InferenceSession.create(DUAL_MODEL_PATH);
  t.after(async () => {
    await dualSession.release();
  });

  assert.deepEqual(dualSession.inputNames, ['input']);
  assert.deepEqual(dualSession.outputNames, ['logits', 'embedding']);

  const imageData = new Float32Array(1 * 3 * 224 * 224);
  for (let i = 0; i < imageData.length; i++) {
    // Deterministic normalized ImageNet-like pattern
    imageData[i] = ((i % 255) / 255 - 0.45) / 0.225;
  }
  const dualInput = new ort.Tensor('float32', imageData, [1, 3, 224, 224]);
  const dualStart = performance.now();
  const dualOut = await dualSession.run({ input: dualInput });
  const dualLatencyMs = Math.round(performance.now() - dualStart);

  assert.equal(dualOut.logits.dims[1], 10);
  assert.equal(dualOut.embedding.dims[1], 1280);
  const realEmbedding = new Float32Array(dualOut.embedding.data);
  assert.ok(realEmbedding.every((v) => Number.isFinite(v)), 'Dual-backbone embedding must be finite');
  console.log(`[Test] affectnet_enet_b0_dual.onnx inference: latency=${dualLatencyMs}ms, logits[0..2]=${Array.from(dualOut.logits.data).slice(0, 3).map((x) => x.toFixed(4))}, emb[0..2]=${Array.from(realEmbedding.slice(0, 3)).map((x) => x.toFixed(4))}`);

  // 2. Initialize CandidateBService with real candidate_b_g_raw.onnx + config
  const candB = CandidateBService.createIsolatedInstance();
  t.after(async () => {
    await candB.dispose();
  });

  const initialized = await candB.initialize(CAND_B_MODEL_PATH, CAND_B_CONFIG_PATH, config);
  assert.equal(initialized, true);
  assert.equal(candB.isReady(), true);

  // 3. Test 5 Hz (200ms stride) throttling
  const tracker = createKinematicTrackerState(1000);
  const mp0 = extractMediaPipeKinematicFeatures(
    { faceDetected: true, ear: 0.29, mar: 0.14, gazeScore: 0.95, pose: { yaw: 1, pitch: -2, roll: 0.5 }, timestampMs: 1000 },
    tracker
  );
  assert.equal(mp0.length, 12);
  assert.equal(mp0[10], 1); // face_pres
  assert.equal(mp0[11], 0); // face_loss_dur

  assert.equal(candB.pushFrame({ embedding: realEmbedding, mpFeatures: mp0, faceDetected: true, timestamp: 1000 }), true);
  // 50ms later -> throttled
  assert.equal(candB.pushFrame({ embedding: realEmbedding, mpFeatures: mp0, faceDetected: true, timestamp: 1050 }), false);
  // 200ms later -> accepted
  const mp1 = extractMediaPipeKinematicFeatures(
    { faceDetected: true, ear: 0.27, mar: 0.16, gazeScore: 0.9, pose: { yaw: 3, pitch: -1, roll: 1 }, timestampMs: 1200 },
    tracker
  );
  assert.equal(candB.pushFrame({ embedding: realEmbedding, mpFeatures: mp1, faceDetected: true, timestamp: 1200 }), true);

  // 4. Insufficient sequence length (< 10 valid frames) -> INSUFFICIENT_DATA with confidence: 0
  const insufficientPred = await candB.inferWindow();
  assert.equal(insufficientPred.status, 'INSUFFICIENT_DATA');
  assert.equal(insufficientPred.confidence, 0);
  assert.equal(insufficientPred.probability, null);
  assert.equal(insufficientPred.valid_frames, 2);
  assert.equal(insufficientPred.model_status, 'RESEARCH_CANDIDATE');

  // 5. Push 12 more valid frames (total 14 >= 10) + 3 missing-face frames (masked)
  let ts = 1400;
  for (let i = 0; i < 12; i++) {
    const mp = extractMediaPipeKinematicFeatures(
      {
        faceDetected: true,
        ear: 0.25 + (i % 3) * 0.01,
        mar: 0.15 + (i % 2) * 0.02,
        gazeScore: 0.85,
        pose: { yaw: i * 0.5, pitch: -1, roll: 0 },
        timestampMs: ts,
      },
      tracker
    );
    assert.equal(candB.pushFrame({ embedding: realEmbedding, mpFeatures: mp, faceDetected: true, timestamp: ts }), true);
    ts += 200;
  }

  for (let i = 0; i < 3; i++) {
    const mpMissing = extractMediaPipeKinematicFeatures({ faceDetected: false, timestampMs: ts }, tracker);
    assert.equal(mpMissing[10], 0); // face_pres = 0
    assert.equal(candB.pushFrame({ embedding: null, mpFeatures: mpMissing, faceDetected: false, timestamp: ts }), true);
    ts += 200;
  }

  // Verify StandardScaler & zero-fill masking on tensor slots
  const { xa, xb, mask, validFrames } = candB.buildScaledTensors();
  assert.equal(validFrames, 14);
  assert.deepEqual(xa.dims, [1, 50, 1280]);
  assert.deepEqual(xb.dims, [1, 50, 12]);
  assert.deepEqual(mask.dims, [1, 50]);

  const maskArr = mask.data;
  // Last 3 slots (47, 48, 49) are missing-face frames -> mask=0 and zero-filled
  for (const tIdx of [0, 10, 47, 48, 49]) {
    assert.equal(maskArr[tIdx], 0, `Slot ${tIdx} must be masked`);
    assert.equal(xa.data[tIdx * 1280], 0, `Masked slot ${tIdx} xa must be zero-filled`);
    assert.equal(xb.data[tIdx * 12], 0, `Masked slot ${tIdx} xb must be zero-filled`);
  }
  // Slot 33..46 are the 14 valid frames -> mask=1
  assert.equal(maskArr[33], 1);
  assert.equal(maskArr[46], 1);

  // 6. Run real ONNX Candidate B inference and verify Platt calibration & uncertainty math
  const pred = await candB.inferWindow();
  assert.equal(pred.status, 'SUCCESS');
  assert.equal(pred.model_status, 'RESEARCH_CANDIDATE');
  assert.equal(pred.valid_frames, 14);
  assert.equal(pred.window_size, 50);
  assert.ok(pred.probability !== null && pred.probability >= 0 && pred.probability <= 1);
  assert.ok(pred.logits && pred.logits.length === 2);

  const expectedZ = config.calibration.platt_coef * (pred.logits[1] - pred.logits[0]) + config.calibration.platt_intercept;
  const expectedP1 = 1 / (1 + Math.exp(-expectedZ));
  const expectedUncertainty = 1 - 2 * Math.abs(expectedP1 - 0.5);
  assert.ok(Math.abs(pred.probability - expectedP1) < 1e-6);
  assert.ok(Math.abs(pred.uncertainty - expectedUncertainty) < 1e-6);
  assert.equal(pred.is_positive, pred.probability >= config.calibration.threshold);
  console.log(`[Test] candidate_b_g_raw.onnx inference: latency=${pred.latencyMs}ms, logits=[${pred.logits.map((v) => v.toFixed(4)).join(', ')}], p1=${pred.probability.toFixed(4)}, uncertainty=${pred.uncertainty.toFixed(4)}, is_positive=${pred.is_positive}`);

  // 7. Model-load failure fallback (graceful degradation, never throws)
  const brokenCandB = CandidateBService.createIsolatedInstance();
  const loadOk = await brokenCandB.initialize('/models/does_not_exist.onnx', '/models/does_not_exist.json');
  assert.equal(loadOk, false);
  assert.equal(brokenCandB.isReady(), false);
  const uninitPred = await brokenCandB.inferWindow();
  assert.equal(uninitPred.status, 'UNINITIALIZED');
  assert.equal(uninitPred.confidence, 0);
  assert.equal(uninitPred.probability, null);

  const affectNet = AffectNetService.getInstance();
  const affectOk = await affectNet.initialize('/models/does_not_exist.onnx');
  assert.equal(affectOk, false);
  assert.equal(affectNet.isReady(), false);

  // 8. Safety contract check: RESEARCH_CANDIDATE never overrides 60s / 300s / INSUFFICIENT_DATA safeguards
  const acSource = fs.readFileSync(path.join(FRONTEND_SRC, 'context/AffectiveContext.tsx'), 'utf-8');
  assert.match(acSource, /candidateB/);
  assert.doesNotMatch(acSource, /candidateB.*evaluateMetrics/);

  // 9. VisionEngine NO_FACE clears stale affectNet state & AffectiveHUD separates ML Shadow from Rule-Based
  const veSource = fs.readFileSync(path.join(FRONTEND_SRC, 'services/visionEngine.ts'), 'utf-8');
  assert.match(veSource, /affectNetStatus:\s*'INITIALIZING'/);
  assert.match(veSource, /candidateBStatus:\s*'INITIALIZING'/);
  assert.match(veSource, /status:\s*'NO_FACE'/);
  const hudSource = fs.readFileSync(path.join(FRONTEND_SRC, 'components/vision/AffectiveHUD.tsx'), 'utf-8');
  assert.match(hudSource, /ML Shadow Inference \(ONNX\)/);
  assert.match(hudSource, /Rule-Based/);
});
