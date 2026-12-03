import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FRONTEND_DIR = process.cwd();
const FRONTEND_SRC = path.join(FRONTEND_DIR, 'src');

async function loadBundledServices() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(
    os.tmpdir(),
    `eduflow_phase5a_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`
  );

  const entrySrc = `
    export {
      CandidateBService,
      createKinematicTrackerState,
      extractMediaPipeKinematicFeatures,
      estimateSolvePnPHeadPose,
      computeRawEAR,
      computeRawMAR,
      computeRawGazeOffset,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/candidateBService.ts'))};
    export { computeFaceCropRect } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/affectNetService.ts'))};
    export { attentionMonitor } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/attentionMonitor.ts'))};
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

function make478Landmarks() {
  const lms = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));

  // Pose landmarks: 1 (nose), 152 (chin), 234 (L temple), 454 (R temple), 33 (L eye outer), 263 (R eye outer)
  lms[1] = { x: 0.50, y: 0.52, z: 0 };
  lms[152] = { x: 0.50, y: 0.72, z: 0 };
  lms[234] = { x: 0.36, y: 0.48, z: 0 };
  lms[454] = { x: 0.64, y: 0.48, z: 0 };

  // Left eye [33, 160, 158, 133, 153, 144] + iris 468
  lms[33] = { x: 0.42, y: 0.42, z: 0 };
  lms[133] = { x: 0.46, y: 0.42, z: 0 };
  lms[160] = { x: 0.435, y: 0.412, z: 0 };
  lms[158] = { x: 0.445, y: 0.412, z: 0 };
  lms[144] = { x: 0.435, y: 0.428, z: 0 };
  lms[153] = { x: 0.445, y: 0.428, z: 0 };
  lms[468] = { x: 0.44, y: 0.42, z: 0 };

  // Right eye [362, 385, 387, 263, 373, 380] + iris 473
  lms[362] = { x: 0.54, y: 0.42, z: 0 };
  lms[263] = { x: 0.58, y: 0.42, z: 0 };
  lms[385] = { x: 0.555, y: 0.412, z: 0 };
  lms[387] = { x: 0.565, y: 0.412, z: 0 };
  lms[380] = { x: 0.555, y: 0.428, z: 0 };
  lms[373] = { x: 0.565, y: 0.428, z: 0 };
  lms[473] = { x: 0.56, y: 0.42, z: 0 };

  // Mouth [13, 14, 82, 87, 312, 317, 61, 291]
  lms[13] = { x: 0.50, y: 0.62, z: 0 };
  lms[14] = { x: 0.50, y: 0.626, z: 0 };
  lms[82] = { x: 0.48, y: 0.62, z: 0 };
  lms[87] = { x: 0.48, y: 0.626, z: 0 };
  lms[312] = { x: 0.52, y: 0.62, z: 0 };
  lms[317] = { x: 0.52, y: 0.626, z: 0 };
  lms[61] = { x: 0.46, y: 0.623, z: 0 };
  lms[291] = { x: 0.54, y: 0.623, z: 0 };

  return lms;
}

test('Phase 5A Parity Corrections: solvePnP pose, v_head, gaze_offset, EAR/MAR, and face crop', async (t) => {
  const { mod, tmpOut } = await loadBundledServices();
  t.after(() => {
    try {
      fs.unlinkSync(tmpOut);
    } catch {}
  });

  const {
    createKinematicTrackerState,
    extractMediaPipeKinematicFeatures,
    estimateSolvePnPHeadPose,
    computeRawEAR,
    computeRawMAR,
    computeRawGazeOffset,
    computeFaceCropRect,
    attentionMonitor,
  } = mod;

  // 1. Pitch & Head Pose parity against Python cv2.solvePnP reference vectors
  const pnpCases = [
    {
      name: 'frontal',
      pts: { 1: [0.50, 0.52], 152: [0.50, 0.72], 234: [0.36, 0.48], 454: [0.64, 0.48], 33: [0.42, 0.42], 263: [0.58, 0.42] },
      expected: { yaw: 0.0, pitch: 74.695267, roll: 0.0 },
    },
    {
      name: 'yaw_right',
      pts: { 1: [0.55, 0.52], 152: [0.53, 0.72], 234: [0.39, 0.48], 454: [0.65, 0.48], 33: [0.46, 0.42], 263: [0.61, 0.42] },
      expected: { yaw: 3.740334, pitch: 73.138570, roll: -1.519112 },
    },
    {
      name: 'pitch_down',
      pts: { 1: [0.50, 0.58], 152: [0.50, 0.76], 234: [0.36, 0.48], 454: [0.64, 0.48], 33: [0.42, 0.45], 263: [0.58, 0.45] },
      expected: { yaw: 0.0, pitch: 68.132583, roll: 0.0 },
    },
    {
      name: 'pitch_up',
      pts: { 1: [0.50, 0.46], 152: [0.50, 0.67], 234: [0.36, 0.48], 454: [0.64, 0.48], 33: [0.42, 0.39], 263: [0.58, 0.39] },
      expected: { yaw: 0.0, pitch: 83.240731, roll: 0.0 },
    },
    {
      name: 'roll_cw',
      pts: { 1: [0.50, 0.52], 152: [0.47, 0.72], 234: [0.37, 0.45], 454: [0.63, 0.51], 33: [0.43, 0.40], 263: [0.59, 0.44] },
      expected: { yaw: 0.171600, pitch: 73.472983, roll: 9.738705 },
    },
  ];

  for (const c of pnpCases) {
    const lms = make478Landmarks();
    for (const [idx, [x, y]] of Object.entries(c.pts)) {
      lms[Number(idx)] = { x, y, z: 0 };
    }
    const pose = estimateSolvePnPHeadPose(lms, 640, 480);
    assert.ok(
      Math.abs(pose.yaw - c.expected.yaw) < 0.05,
      `${c.name} yaw mismatch: got ${pose.yaw}, expected ${c.expected.yaw}`
    );
    assert.ok(
      Math.abs(pose.pitch - c.expected.pitch) < 0.05,
      `${c.name} pitch mismatch: got ${pose.pitch}, expected ${c.expected.pitch}`
    );
    assert.ok(
      Math.abs(pose.roll - c.expected.roll) < 0.05,
      `${c.name} roll mismatch: got ${pose.roll}, expected ${c.expected.roll}`
    );

    const amPose = attentionMonitor.calculateSolvePnPHeadPose(lms, 640, 480);
    assert.ok(Math.abs(amPose.pitch - pose.pitch) < 1e-6);
  }

  // 2. Head velocity v_head without / dtSec at 5 Hz (200 ms stride) and 400 ms stride
  const trackerV = createKinematicTrackerState(1000);
  const f0 = extractMediaPipeKinematicFeatures(
    { faceDetected: true, ear: 0.35, mar: 0.06, gazeScore: 1, pose: { yaw: 0, pitch: 68, roll: 0 }, timestampMs: 1000 },
    trackerV
  );
  assert.equal(f0[9], 0);
  const f1 = extractMediaPipeKinematicFeatures(
    { faceDetected: true, ear: 0.35, mar: 0.06, gazeScore: 1, pose: { yaw: 3, pitch: 72, roll: 0 }, timestampMs: 1200 },
    trackerV
  );
  // ||(3, 4, 0)||_2 = 5.0 (NOT 5.0 / 0.2 = 25.0)
  assert.ok(Math.abs(f1[9] - 5.0) < 1e-5, `Expected v_head=5.0, got ${f1[9]}`);

  const f2 = extractMediaPipeKinematicFeatures(
    { faceDetected: true, ear: 0.35, mar: 0.06, gazeScore: 1, pose: { yaw: 3, pitch: 72, roll: 12 }, timestampMs: 1600 },
    trackerV
  );
  assert.ok(Math.abs(f2[9] - 12.0) < 1e-5, `Expected v_head=12.0 regardless of 400ms dt, got ${f2[9]}`);

  // 3. Gaze offset parity: hypot(gaze_h, gaze_v) from iris landmarks 468 & 473
  const lmsCentered = make478Landmarks();
  assert.ok(Math.abs(computeRawGazeOffset(lmsCentered) - 0.0) < 1e-6);

  const lmsDeflected = make478Landmarks();
  // Left iris shifted right by half-width (h_left = +0.5) and down by 0.004
  // Python eye_h = hypot(p160 - p153) = hypot(0.01, 0.016)
  lmsDeflected[468] = { x: 0.45, y: 0.424, z: 0 };
  lmsDeflected[473] = { x: 0.57, y: 0.424, z: 0 };
  const expectedEyeH = Math.hypot(0.01, 0.016);
  const expectedGaze = Math.hypot(0.5, 0.004 / (expectedEyeH / 2));
  assert.ok(
    Math.abs(computeRawGazeOffset(lmsDeflected) - expectedGaze) < 1e-5,
    `Expected gaze_offset=${expectedGaze}, got ${computeRawGazeOffset(lmsDeflected)}`
  );

  // Missing or invalid iris landmarks safely return 0.0
  assert.equal(computeRawGazeOffset(lmsCentered.slice(0, 468)), 0.0);
  const lmsNaN = make478Landmarks();
  lmsNaN[468] = { x: Number.NaN, y: 0.42, z: 0 };
  assert.equal(computeRawGazeOffset(lmsNaN), 0.0);

  // 4. Raw EAR & MAR + full 12-d extraction from 478 landmarks
  const rawEar = computeRawEAR(lmsCentered);
  const rawMar = computeRawMAR(lmsCentered);
  assert.ok(rawEar !== null && Math.abs(rawEar - 0.4) < 1e-5, `Expected raw EAR=0.4, got ${rawEar}`);
  assert.ok(rawMar !== null && Math.abs(rawMar - 0.1125) < 1e-5, `Expected raw MAR=0.1125, got ${rawMar}`);

  const lmTracker = createKinematicTrackerState(2000);
  const lmFeat0 = extractMediaPipeKinematicFeatures(
    { faceDetected: true, landmarks: lmsCentered, frameWidth: 640, frameHeight: 480, timestampMs: 2000 },
    lmTracker
  );
  assert.ok(Math.abs(lmFeat0[0] - 0.4) < 1e-5);
  assert.ok(Math.abs(lmFeat0[2] - 0.1125) < 1e-5);
  assert.ok(Math.abs(lmFeat0[4] - 0.0) < 1e-6);
  assert.ok(Math.abs(lmFeat0[7] - 74.695267) < 0.05);
  assert.equal(lmFeat0[10], 1);
  assert.equal(lmFeat0[11], 0);

  const lmFeat1 = extractMediaPipeKinematicFeatures(
    { faceDetected: true, landmarks: lmsDeflected, frameWidth: 640, frameHeight: 480, timestampMs: 2200 },
    lmTracker
  );
  assert.ok(Math.abs(lmFeat1[4] - expectedGaze) < 1e-5);
  assert.ok(Math.abs(lmFeat1[5] - expectedGaze) < 1e-5); // delta_gaze

  // Missing face handling
  const lmMissing = extractMediaPipeKinematicFeatures({ faceDetected: false, timestampMs: 2400 }, lmTracker);
  assert.equal(lmMissing[10], 0);
  assert.ok(Math.abs(lmMissing[11] - 0.2) < 1e-6);

  // 5. AffectNet face crop parity: rectangular min/max + 20% margin clamped to frame bounds
  const cropLms = [
    { x: 0.25, y: 0.20, z: 0 }, // x1 = 160, y1 = 96
    { x: 0.55, y: 0.80, z: 0 }, // x2 = 352, y2 = 384 -> w=192, h=288; mw=38, mh=57
  ];
  const rect = computeFaceCropRect(cropLms, 640, 480);
  assert.deepEqual(rect, {
    cropX: 122, // 160 - 38
    cropY: 39,  // 96 - 57
    cropW: 268, // (352 + 38) - 122 = 390 - 122
    cropH: 402, // (384 + 57) - 39  = 441 - 39
  });

  // Edge clamping test
  const edgeCrop = computeFaceCropRect(
    [
      { x: 0.01, y: 0.01, z: 0 },
      { x: 0.99, y: 0.99, z: 0 },
    ],
    640,
    480
  );
  assert.deepEqual(edgeCrop, { cropX: 0, cropY: 0, cropW: 640, cropH: 480 });
});
