import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FRONTEND_DIR = process.cwd();
const FRONTEND_SRC = path.join(FRONTEND_DIR, 'src');
const BUNDLE_PATH = path.join(FRONTEND_DIR, 'public', 'models', 'candidate_a_4state_bundle.json');

async function loadCandidateAService() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(os.tmpdir(), `eduflow_canda_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`);

  const entrySrc = `
    export {
      CandidateAService,
      CANDIDATE_A_FEATURE_NAMES,
      extractCandidateAFeatures,
      scaleCandidateAFeatures,
      predictXgbSoftprob,
      toAdaptiveDiagnosticSummary,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateAService.ts'))};
    export {
      computeRawEAR,
      computeRawMAR,
      computeRawGazeOffset,
      estimateSolvePnPHeadPose,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateBService.ts'))};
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
    try {
      fs.unlinkSync(tmpOut);
    } catch {
      // ignore temp cleanup errors
    }
  }
}

function makeSyntheticLandmarks({ earOpen = 0.32, marOpen = 0.12, yawShift = 0 } = {}) {
  const lm = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // Head pose landmarks: nose(1), chin(152), leftTemple(234), rightTemple(454), leftOuter(33), rightOuter(263)
  lm[1] = { x: 0.5 + yawShift, y: 0.5, z: -0.05 };
  lm[152] = { x: 0.5 + yawShift * 0.5, y: 0.78, z: 0.02 };
  lm[234] = { x: 0.32, y: 0.45, z: 0.08 };
  lm[454] = { x: 0.68, y: 0.45, z: 0.08 };

  // Left eye: [33, 160, 158, 133, 153, 144]
  const dy = earOpen * 0.06;
  lm[33] = { x: 0.38, y: 0.42, z: 0 };
  lm[133] = { x: 0.44, y: 0.42, z: 0 };
  lm[160] = { x: 0.40, y: 0.42 - dy, z: 0 };
  lm[144] = { x: 0.40, y: 0.42 + dy, z: 0 };
  lm[158] = { x: 0.42, y: 0.42 - dy, z: 0 };
  lm[153] = { x: 0.42, y: 0.42 + dy, z: 0 };
  lm[468] = { x: 0.41, y: 0.42, z: 0 };

  // Right eye: [362, 385, 387, 263, 373, 380]
  lm[362] = { x: 0.56, y: 0.42, z: 0 };
  lm[263] = { x: 0.62, y: 0.42, z: 0 };
  lm[385] = { x: 0.58, y: 0.42 - dy, z: 0 };
  lm[380] = { x: 0.58, y: 0.42 + dy, z: 0 };
  lm[387] = { x: 0.60, y: 0.42 - dy, z: 0 };
  lm[373] = { x: 0.60, y: 0.42 + dy, z: 0 };
  lm[473] = { x: 0.59, y: 0.42, z: 0 };

  // Mouth: 13, 14, 61, 291, 82, 87, 312, 317
  const mdy = marOpen * 0.04;
  lm[61] = { x: 0.45, y: 0.62, z: 0 };
  lm[291] = { x: 0.55, y: 0.62, z: 0 };
  lm[13] = { x: 0.50, y: 0.62 - mdy, z: 0 };
  lm[14] = { x: 0.50, y: 0.62 + mdy, z: 0 };
  lm[82] = { x: 0.48, y: 0.62 - mdy, z: 0 };
  lm[87] = { x: 0.48, y: 0.62 + mdy, z: 0 };
  lm[312] = { x: 0.52, y: 0.62 - mdy, z: 0 };
  lm[317] = { x: 0.52, y: 0.62 + mdy, z: 0 };

  return lm;
}

test('Candidate A 4-state bundle exists, matches 13-feature order, and achieves exact Python XGBoost parity (< 1e-5)', async () => {
  assert.equal(fs.existsSync(BUNDLE_PATH), true, `Missing bundle at ${BUNDLE_PATH}`);
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf-8'));

  const mod = await loadCandidateAService();
  assert.deepEqual(bundle.features, [...mod.CANDIDATE_A_FEATURE_NAMES]);
  assert.equal(bundle.features.length, 13);

  const svc = new mod.CandidateAService();
  assert.equal(svc.initializeFromBundle(bundle), true);

  let maxAbsDiff = 0;
  let totalLatencyMs = 0;
  for (const sample of bundle.reference_samples) {
    const pred = svc.predictFromRawVector(sample.raw_features, 1_700_000_000_000, 30, 10);
    assert.equal(pred.status, 'SUCCESS');
    totalLatencyMs += pred.latency_ms;

    for (const target of ['Engagement', 'Boredom', 'Confusion', 'Frustration']) {
      const got = pred.states[target].probabilities;
      const exp = sample.expected_probs[target];
      const sum = got.reduce((a, b) => a + b, 0);
      assert.ok(Math.abs(sum - 1.0) < 1e-5, `${target} probability sum=${sum}`);
      for (let c = 0; c < 4; c += 1) {
        const diff = Math.abs(got[c] - exp[c]);
        if (diff > maxAbsDiff) maxAbsDiff = diff;
        assert.ok(diff < 1e-5, `${target} class ${c} diff=${diff}`);
      }
    }
  }

  console.log(
    `[CandidateA Parity] 4 targets x ${bundle.reference_samples.length} samples verified, maxAbsDiff=${maxAbsDiff.toExponential(2)}, avgLatency=${(totalLatencyMs / bundle.reference_samples.length).toFixed(3)}ms`
  );
});

test('Candidate A live landmark pipeline requires temporal span, updates all 4 states, and enforces NO_FACE guardrails', async () => {
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf-8'));
  const mod = await loadCandidateAService();
  const svc = new mod.CandidateAService();
  svc.initializeFromBundle(bundle);

  // First few frames: INSUFFICIENT_DATA
  const lmOpen = makeSyntheticLandmarks({ earOpen: 0.32, marOpen: 0.12 });
  const p0 = svc.pushLandmarksFrame({ timestampMs: 1000, faceDetected: true, landmarks: lmOpen });
  assert.equal(p0.status, 'INSUFFICIENT_DATA');

  // Push 12 frames spanning 3.3s (1000..4300ms) with a blink in the middle
  let latest = p0;
  for (let i = 1; i <= 11; i += 1) {
    const lm = i === 5
      ? makeSyntheticLandmarks({ earOpen: 0.08, marOpen: 0.12 })
      : makeSyntheticLandmarks({ earOpen: 0.32, marOpen: 0.12, yawShift: (i % 3) * 0.01 });
    latest = svc.pushLandmarksFrame({
      timestampMs: 1000 + i * 300,
      faceDetected: true,
      landmarks: lm,
    });
  }

  assert.equal(latest.status, 'SUCCESS');
  assert.equal(latest.calibration_status, 'UNCALIBRATED_INDEPENDENT');
  assert.equal('dominant_state' in latest, false);
  for (const target of ['Engagement', 'Boredom', 'Confusion', 'Frustration']) {
    assert.ok(latest.states[target].confidence > 0 && latest.states[target].confidence <= 1);
  }
  assert.equal(latest.raw_features?.face_presence_ratio, 1);

  const diag = mod.toAdaptiveDiagnosticSummary(latest);
  assert.equal(diag?.shadowOnly, true);
  assert.equal(diag?.calibrationStatus, 'UNCALIBRATED_INDEPENDENT');

  // Clear buffer and feed NO_FACE frames
  svc.resetBuffer();
  const noFacePred = svc.pushLandmarksFrame({ timestampMs: 20000, faceDetected: false, landmarks: [] });
  assert.equal(noFacePred.status, 'NO_FACE');
  assert.equal(mod.toAdaptiveDiagnosticSummary(noFacePred), null);
});

test('Candidate A sustained 30s session (300 frames), 10s window pruning, face-loss recovery, latency, and start/stop lifecycle', async () => {
  const bundle = JSON.parse(fs.readFileSync(BUNDLE_PATH, 'utf-8'));
  const mod = await loadCandidateAService();
  const svc = new mod.CandidateAService();
  svc.initializeFromBundle(bundle);

  const latencies = [];
  const heapStart = process.memoryUsage().heapUsed;

  // 30 seconds at 10 Hz = 300 frames
  for (let i = 0; i < 300; i += 1) {
    const ts = 10_000 + i * 100;
    const isBlink = i % 35 === 0;
    const lm = makeSyntheticLandmarks({
      earOpen: isBlink ? 0.08 : 0.31,
      marOpen: i % 80 === 0 ? 0.45 : 0.12,
      yawShift: Math.sin(i * 0.05) * 0.015,
    });
    const pred = svc.pushLandmarksFrame({ timestampMs: ts, faceDetected: true, landmarks: lm });
    if (pred.status === 'SUCCESS') {
      latencies.push(pred.latency_ms);
      assert.ok(pred.buffer_frames <= 101, `10s window leaked frames: ${pred.buffer_frames}`);
      assert.ok(pred.window_span_sec <= 10.01, `10s window span exceeded: ${pred.window_span_sec}`);
    }
  }

  assert.ok(latencies.length >= 250, `Expected >=250 SUCCESS inferences, got ${latencies.length}`);
  latencies.sort((a, b) => a - b);
  const p50 = latencies[Math.floor(latencies.length * 0.5)];
  const p95 = latencies[Math.floor(latencies.length * 0.95)];
  const maxLat = latencies[latencies.length - 1];
  const heapDeltaMb = (process.memoryUsage().heapUsed - heapStart) / (1024 * 1024);

  assert.ok(p95 < 10, `p95 latency too high: ${p95}ms`);
  console.log(
    `[CandidateA Sustained 30s] inferences=${latencies.length}, p50=${p50.toFixed(3)}ms, p95=${p95.toFixed(3)}ms, max=${maxLat.toFixed(3)}ms, heapDelta=${heapDeltaMb.toFixed(2)}MB`
  );

  // Face loss for 11 seconds -> prunes all face frames -> NO_FACE
  let afterLoss = null;
  for (let j = 1; j <= 11; j += 1) {
    afterLoss = svc.pushLandmarksFrame({
      timestampMs: 40_000 + j * 1000,
      faceDetected: false,
      landmarks: [],
    });
  }
  assert.equal(afterLoss.status, 'NO_FACE');

  // Face recovery -> needs new span -> SUCCESS
  let recovered = null;
  for (let k = 1; k <= 12; k += 1) {
    recovered = svc.pushLandmarksFrame({
      timestampMs: 52_000 + k * 250,
      faceDetected: true,
      landmarks: makeSyntheticLandmarks({ earOpen: 0.32, marOpen: 0.12 }),
    });
  }
  assert.equal(recovered.status, 'SUCCESS');

  // Repeated start/stop/dispose lifecycle (5 cycles)
  for (let cycle = 0; cycle < 5; cycle += 1) {
    svc.dispose();
    assert.equal(svc.getStatus(), 'UNINITIALIZED');
    assert.equal(svc.initializeFromBundle(bundle), true);
    const p = svc.pushLandmarksFrame({
      timestampMs: 70_000 + cycle * 1000,
      faceDetected: true,
      landmarks: makeSyntheticLandmarks(),
    });
    assert.equal(p.status, 'INSUFFICIENT_DATA');
  }
  svc.dispose();
});

test('Python vs Browser MediaPipe landmark feature parity (EAR, MAR, Gaze Offset, solvePnP Head Pose)', async () => {
  const mod = await loadCandidateAService();
  const P = (x, y, z = 0) => ({ x, y, z });
  const lm = Array.from({ length: 478 }, () => P(0.5, 0.5, 0));
  lm[1] = P(0.51, 0.5, -0.05); lm[152] = P(0.505, 0.78, 0.02);
  lm[234] = P(0.32, 0.45, 0.08); lm[454] = P(0.68, 0.45, 0.08);
  lm[33] = P(0.38, 0.42); lm[133] = P(0.44, 0.42); lm[160] = P(0.40, 0.40);
  lm[144] = P(0.40, 0.44); lm[158] = P(0.42, 0.40); lm[153] = P(0.42, 0.44); lm[468] = P(0.415, 0.42);
  lm[362] = P(0.56, 0.42); lm[263] = P(0.62, 0.42); lm[385] = P(0.58, 0.40);
  lm[380] = P(0.58, 0.44); lm[387] = P(0.60, 0.40); lm[373] = P(0.60, 0.44); lm[473] = P(0.595, 0.42);
  lm[61] = P(0.45, 0.62); lm[291] = P(0.55, 0.62); lm[13] = P(0.50, 0.61); lm[14] = P(0.50, 0.63);
  lm[82] = P(0.48, 0.61); lm[87] = P(0.48, 0.63); lm[312] = P(0.52, 0.61); lm[317] = P(0.52, 0.63);

  const ear = mod.computeRawEAR(lm);
  const mar = mod.computeRawMAR(lm);
  const gazeOffset = mod.computeRawGazeOffset(lm);
  const pose = mod.estimateSolvePnPHeadPose(lm, 640, 480);

  // Reference values computed directly by ml/daisee_rich_feature_extraction_v2.py
  const pyRef = {
    ear: 0.6666666666666667,
    mar: 0.30000000000000016,
    gazeOffset: 0.16666666666666413,
    yaw: -0.03624199253940246,
    pitch: 68.50873547385736,
    roll: -0.5852597902410082,
  };

  assert.ok(Math.abs(ear - pyRef.ear) < 1e-9, `EAR diff=${Math.abs(ear - pyRef.ear)}`);
  assert.ok(Math.abs(mar - pyRef.mar) < 1e-9, `MAR diff=${Math.abs(mar - pyRef.mar)}`);
  assert.ok(Math.abs(gazeOffset - pyRef.gazeOffset) < 1e-9, `Gaze diff=${Math.abs(gazeOffset - pyRef.gazeOffset)}`);
  assert.ok(Math.abs(pose.yaw - pyRef.yaw) < 0.05, `Yaw diff=${Math.abs(pose.yaw - pyRef.yaw)}`);
  assert.ok(Math.abs(pose.pitch - pyRef.pitch) < 0.05, `Pitch diff=${Math.abs(pose.pitch - pyRef.pitch)}`);
  assert.ok(Math.abs(pose.roll - pyRef.roll) < 0.05, `Roll diff=${Math.abs(pose.roll - pyRef.roll)}`);
  console.log(
    `[Feature Parity] EAR=${ear.toFixed(6)}, MAR=${mar.toFixed(6)}, Gaze=${gazeOffset.toFixed(6)}, Pose=(${pose.yaw.toFixed(3)}, ${pose.pitch.toFixed(3)}, ${pose.roll.toFixed(3)})`
  );
});
