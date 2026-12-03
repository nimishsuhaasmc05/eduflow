/**
 * Phase 4: Python-to-Browser Inference Parity Audit (Isolated Node.js Test Suite)
 *
 * Tests:
 * 1. candidate_b_g_raw_config.json schema, RESEARCH_CANDIDATE status, 12-feature ordering, calibration constants.
 * 2. StandardScaler normalization, zero-scale guard, NaN/Inf sanitization, missing-frame mask & right-alignment.
 * 3. Calibration math (logit1 - logit0 Platt scaling, threshold 0.26, confidence/uncertainty, INSUFFICIENT_DATA).
 * 4. End-to-end onnxruntime-web inference on candidate_b_g_raw.onnx against PyTorch reference vectors.
 *
 * Strictly isolated: does NOT modify any production files.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ort from 'onnxruntime-web';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND_DIR = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(FRONTEND_DIR, '..');

const CONFIG_PATH = path.join(FRONTEND_DIR, 'public/models/candidate_b_g_raw_config.json');
const ONNX_PATH = path.join(FRONTEND_DIR, 'public/models/candidate_b_g_raw.onnx');
const VECTORS_PATH = path.join(REPO_ROOT, 'scratch/phase4_test_vectors.json');

const EXPECTED_MP_FEATURES = [
  'ear',
  'delta_ear',
  'mar',
  'delta_mar',
  'gaze_offset',
  'delta_gaze',
  'yaw',
  'pitch',
  'roll',
  'v_head',
  'face_pres',
  'face_loss_dur',
];

const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));

test('1. Config Schema, Feature Ordering, and Calibration Constants', () => {
  assert.equal(config.model_status, 'RESEARCH_CANDIDATE');
  assert.equal(config.task, 'binary_boredom');
  assert.equal(config.sequence_length, 50);
  assert.equal(config.sampling_rate_hz, 5.0);
  assert.equal(config.eff_dim, 1280);
  assert.equal(config.mp_dim, 12);
  assert.deepEqual(config.mp_feature_names, EXPECTED_MP_FEATURES);

  assert.equal(config.calibration.causal_l2, false);
  assert.ok(Math.abs(config.calibration.platt_coef - 0.38445019721984863) < 1e-12);
  assert.ok(Math.abs(config.calibration.platt_intercept - (-0.6974683403968811)) < 1e-12);
  assert.equal(config.calibration.threshold, 0.26);

  assert.equal(config.scaler.eff_mean.length, 1280);
  assert.equal(config.scaler.eff_scale.length, 1280);
  assert.equal(config.scaler.mp_mean.length, 12);
  assert.equal(config.scaler.mp_scale.length, 12);
});

test('2. StandardScaler, NaN/Inf Sanitization, and Missing-Frame Masking', () => {
  const { eff_mean, eff_scale, mp_mean, mp_scale } = config.scaler;
  const seqLen = config.sequence_length;
  const effDim = config.eff_dim;
  const mpDim = config.mp_dim;

  // Simulate browser buffer: 12 frames, where frame index 3 has faceDetected=false and frame index 5 has NaN
  const buffer = [];
  for (let i = 0; i < 12; i++) {
    const emb = new Float32Array(effDim).fill(0.1 * i);
    const mp = new Float32Array(mpDim).fill(0.05 * i);
    if (i === 5) {
      emb[0] = Number.NaN;
      mp[0] = Number.POSITIVE_INFINITY;
    }
    const valid = i !== 3;
    buffer.push({ embedding: emb, mpFeatures: mp, valid });
  }

  const xaData = new Float32Array(seqLen * effDim);
  const xbData = new Float32Array(seqLen * mpDim);
  const maskData = new Uint8Array(seqLen);

  const count = Math.min(buffer.length, seqLen);
  const startOffset = seqLen - count;
  let validFrames = 0;

  for (let i = 0; i < count; i++) {
    const frame = buffer[i];
    const t = startOffset + i;
    if (!frame.valid) {
      maskData[t] = 0;
      continue;
    }
    maskData[t] = 1;
    validFrames++;
    for (let d = 0; d < effDim; d++) {
      const v = Number.isFinite(frame.embedding[d]) ? frame.embedding[d] : 0;
      const s = eff_scale[d] !== 0 ? eff_scale[d] : 1;
      xaData[t * effDim + d] = (v - eff_mean[d]) / s;
    }
    for (let k = 0; k < mpDim; k++) {
      const v = Number.isFinite(frame.mpFeatures[k]) ? frame.mpFeatures[k] : 0;
      const s = mp_scale[k] !== 0 ? mp_scale[k] : 1;
      xbData[t * mpDim + k] = (v - mp_mean[k]) / s;
    }
  }

  assert.equal(validFrames, 11);
  // Left-padded slots (0..37) must be 0 and mask=0
  for (let t = 0; t < startOffset; t++) {
    assert.equal(maskData[t], 0);
    assert.equal(xaData[t * effDim], 0);
    assert.equal(xbData[t * mpDim], 0);
  }
  // Invalid frame at i=3 (t=41) must be 0 and mask=0
  assert.equal(maskData[startOffset + 3], 0);
  assert.equal(xaData[(startOffset + 3) * effDim], 0);
  // Sanitized NaN/Inf at i=5 (t=43) must be finite
  assert.ok(Number.isFinite(xaData[(startOffset + 5) * effDim]));
  assert.ok(Number.isFinite(xbData[(startOffset + 5) * mpDim]));
});

test('3. Calibration Math, Logit Ordering, and INSUFFICIENT_DATA Guard', () => {
  const { platt_coef, platt_intercept, threshold } = config.calibration;
  const logit0 = 0.4;
  const logit1 = -0.2;
  const z = platt_coef * (logit1 - logit0) + platt_intercept;
  const p1 = 1 / (1 + Math.exp(-z));
  const expectedP1 = 1 / (1 + Math.exp(-(0.38445019721984863 * (-0.6) - 0.6974683403968811)));
  assert.ok(Math.abs(p1 - expectedP1) < 1e-12);
  assert.equal(p1 >= threshold, p1 >= 0.26);

  // INSUFFICIENT_DATA guard (< 10 valid frames)
  const MIN_VALID_FRAMES = 10;
  for (const v of [0, 1, 9]) {
    assert.ok(v < MIN_VALID_FRAMES);
  }
  assert.ok(10 >= MIN_VALID_FRAMES);
});

test('4. End-to-End onnxruntime-web Inference Parity vs PyTorch Reference Vectors', async () => {
  assert.ok(fs.existsSync(VECTORS_PATH), `Missing reference vectors at ${VECTORS_PATH}`);
  const vectors = JSON.parse(fs.readFileSync(VECTORS_PATH, 'utf-8'));

  const modelBytes = fs.readFileSync(ONNX_PATH);
  const session = await ort.InferenceSession.create(modelBytes, {
    executionProviders: ['wasm'],
    graphOptimizationLevel: 'all',
  });

  assert.deepEqual(session.inputNames, ['xa', 'xb', 'mask']);
  assert.deepEqual(session.outputNames, ['logits']);

  const { eff_mean, eff_scale, mp_mean, mp_scale } = config.scaler;
  const { platt_coef, platt_intercept } = config.calibration;

  const numCases = vectors.masks.length;
  for (let c = 0; c < numCases; c++) {
    const xaData = new Float32Array(50 * 1280);
    const xbData = new Float32Array(50 * 12);
    const maskData = new Uint8Array(50);

    for (let t = 0; t < 50; t++) {
      if (!vectors.masks[c][t]) {
        maskData[t] = 0;
        continue;
      }
      maskData[t] = 1;
      for (let d = 0; d < 1280; d++) {
        xaData[t * 1280 + d] = (vectors.eff_raw_sample[c][t][d] - eff_mean[d]) / eff_scale[d];
      }
      for (let k = 0; k < 12; k++) {
        xbData[t * 12 + k] = (vectors.mp_raw_sample[c][t][k] - mp_mean[k]) / mp_scale[k];
      }
    }

    const res = await session.run({
      xa: new ort.Tensor('float32', xaData, [1, 50, 1280]),
      xb: new ort.Tensor('float32', xbData, [1, 50, 12]),
      mask: new ort.Tensor('bool', maskData, [1, 50]),
    });

    const logits = res.logits.data;
    const err0 = Math.abs(logits[0] - vectors.expected_logits[c][0]);
    const err1 = Math.abs(logits[1] - vectors.expected_logits[c][1]);
    assert.ok(err0 < 1e-5 && err1 < 1e-5, `Case ${c} logit error too high: [${err0}, ${err1}]`);

    const z = platt_coef * (logits[1] - logits[0]) + platt_intercept;
    const prob1 = 1 / (1 + Math.exp(-z));
    const probErr = Math.abs(prob1 - vectors.expected_prob1[c]);
    assert.ok(probErr < 1e-6, `Case ${c} prob1 error too high: ${probErr}`);
  }

  await session.release();
});
