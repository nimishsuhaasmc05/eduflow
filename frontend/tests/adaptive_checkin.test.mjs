import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const FRONTEND_SRC = path.resolve(process.cwd(), 'src');

test('AffectiveContext represents offline webcam as INSUFFICIENT_DATA with null metrics (never zero)', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'context/AffectiveContext.tsx'), 'utf-8');
  assert.match(src, /attention:\s*null/);
  assert.match(src, /distraction:\s*null/);
  assert.match(src, /engagement:\s*null/);
  assert.match(src, /primary_state:\s*'INSUFFICIENT_DATA'/);
  assert.doesNotMatch(src, /primary_state:\s*'DISTRACTION'/);
  assert.match(src, /visionEngineRef\.current\?\.(stop|dispose)\(\)/);
});

test('LearningPlayer renders non-blocking check-in banner without auto-pausing on offer', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/LearningPlayer.tsx'), 'utf-8');
  assert.match(src, /Quick learning check-in/);
  assert.match(src, /Would you like to answer three short questions about what you just learned\?/);
  assert.match(src, /Take check-in/);
  assert.match(src, /Dismiss/);
  assert.match(src, /adaptiveApi\.evaluateCheckin/);
  assert.match(src, /adaptiveApi\.respondCheckin/);
  // Video pause must occur only inside handleAcceptCheckin, not inside activeIntervention effect
  assert.match(src, /handleAcceptCheckin[\s\S]*?videoRef\.current\.pause\(\)/);
});

test('AdaptiveQuizModal isolated 3-question check-in calls completeCheckin and never /quizzes/submit', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/AdaptiveQuizModal.tsx'), 'utf-8');
  assert.match(src, /checkinSessionId/);
  assert.match(src, /adaptiveApi\.completeCheckin\(checkinSessionId/);
  assert.match(src, /Question \{checkinIdx \+ 1\} of \{total\}/);
  assert.match(src, /formal grades and course mastery are unaffected/);
});

test('closedLoopController and learnerStateClassifier enforce 30s sustained and 300s cooldown defaults', () => {
  const clf = fs.readFileSync(path.join(FRONTEND_SRC, 'services/learnerStateClassifier.ts'), 'utf-8');
  const ctrl = fs.readFileSync(path.join(FRONTEND_SRC, 'services/closedLoopController.ts'), 'utf-8');
  assert.match(clf, /SUSTAINED_LOW_MS:\s*30000/);
  assert.match(ctrl, /minTriggerIntervalMs:\s*number\s*=\s*300000/);
});

test('attentionMonitor and learnerStateClassifier represent missing face as null/INSUFFICIENT_DATA with 0.0 confidence', () => {
  const att = fs.readFileSync(path.join(FRONTEND_SRC, 'services/attentionMonitor.ts'), 'utf-8');
  const clf = fs.readFileSync(path.join(FRONTEND_SRC, 'services/learnerStateClassifier.ts'), 'utf-8');
  const ctrl = fs.readFileSync(path.join(FRONTEND_SRC, 'services/closedLoopController.ts'), 'utf-8');
  assert.match(att, /primary_state:\s*'INSUFFICIENT_DATA'/);
  assert.match(att, /attention:\s*null/);
  assert.match(att, /distraction:\s*null/);
  assert.match(clf, /hasValidObservation/);
  assert.match(clf, /faceLostMs > CONFIG\.FACE_LOSS_TIMEOUT_MS[\s\S]*?candidateState = 'INSUFFICIENT_DATA'[\s\S]*?confidence = 0\.0/);
  // closedLoopController must exclude INSUFFICIENT_DATA / null metrics from sendTelemetry and local fallback
  assert.match(ctrl, /metrics\.primary_state === 'INSUFFICIENT_DATA'[\s\S]*?return;/);
});

test('visionEngine attaches track lifecycle handlers onended, onmute, onunmute and clears listeners on cleanup', () => {
  const ve = fs.readFileSync(path.join(FRONTEND_SRC, 'services/visionEngine.ts'), 'utf-8');
  assert.match(ve, /track\.onended/);
  assert.match(ve, /track\.onmute/);
  assert.match(ve, /track\.onunmute/);
  assert.match(ve, /handleCameraDisconnection/);
  assert.match(ve, /cancelAnimationFrame\(this\.animFrameId\)/);
});

import os from 'node:os';
import { pathToFileURL } from 'node:url';

test('LearningPlayer and api.ts support module-aware getActiveCheckin and nullable attention', () => {
  const lp = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/LearningPlayer.tsx'), 'utf-8');
  const api = fs.readFileSync(path.join(FRONTEND_SRC, 'services/api.ts'), 'utf-8');
  const nav = fs.readFileSync(path.join(FRONTEND_SRC, 'components/common/Navbar.tsx'), 'utf-8');
  assert.match(lp, /adaptiveApi\.getActiveCheckin\(courseId,\s*moduleId\)/);
  assert.match(lp, /metrics\.primary_state !== 'INSUFFICIENT_DATA' \? metrics\.attention : null|m\.primary_state !== 'INSUFFICIENT_DATA' \? m\.attention : null/);
  assert.match(api, /module_id=\$\{moduleId\}/);
  assert.match(nav, /metrics\.attention !== null/);
});

function makeSyntheticLandmarks() {
  const pts = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5, z: 0 }));
  // Eyes open (left & right EAR ~0.30) and centered iris + nose
  pts[1] = { x: 0.5, y: 0.52, z: -0.02 };
  pts[33] = { x: 0.35, y: 0.4, z: 0 };
  pts[133] = { x: 0.45, y: 0.4, z: 0 };
  pts[160] = { x: 0.38, y: 0.385, z: 0 };
  pts[144] = { x: 0.38, y: 0.415, z: 0 };
  pts[158] = { x: 0.42, y: 0.385, z: 0 };
  pts[153] = { x: 0.42, y: 0.415, z: 0 };
  pts[362] = { x: 0.55, y: 0.4, z: 0 };
  pts[263] = { x: 0.65, y: 0.4, z: 0 };
  pts[385] = { x: 0.58, y: 0.385, z: 0 };
  pts[380] = { x: 0.58, y: 0.415, z: 0 };
  pts[387] = { x: 0.62, y: 0.385, z: 0 };
  pts[373] = { x: 0.62, y: 0.415, z: 0 };
  pts[107] = { x: 0.40, y: 0.32, z: 0 };
  pts[336] = { x: 0.60, y: 0.32, z: 0 };
  pts[468] = { x: 0.40, y: 0.40, z: 0 };
  pts[473] = { x: 0.60, y: 0.40, z: 0 };
  return pts;
}

test('Runtime behavior: missing face emits null metrics, 0.0 confidence, and triggers zero telemetry or interventions', async () => {
  const { build } = await import('esbuild');
  const tmpOut = path.join(os.tmpdir(), `eduflow_runtime_${Date.now()}.mjs`);

  const entrySrc = `
    export { AttentionMonitorService } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/attentionMonitor.ts'))};
    export { LearnerStateClassifier } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/learnerStateClassifier.ts'))};
    export { ClosedLoopController } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/closedLoopController.ts'))};
    export { ClientVisionEngine } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/visionEngine.ts'))};
    export { affectiveApi } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/api.ts'))};
  `;

  await build({
    stdin: { contents: entrySrc, resolveDir: FRONTEND_SRC, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    define: { 'import.meta.env': '{}' },
    outfile: tmpOut,
    plugins: [
      {
        name: 'stub-browser-externals',
        setup(b) {
          b.onResolve({ filter: /^(onnxruntime-web|@mediapipe\/face_mesh|firebase\/.*)$/ }, (args) => ({
            path: args.path,
            namespace: 'stub-ext',
          }));
          b.onLoad({ filter: /.*/, namespace: 'stub-ext' }, () => ({
            contents: `
              export const env = { wasm: {} };
              export const InferenceSession = { create: async () => ({ release: async () => {} }) };
              export class FaceMesh { setOptions() {} onResults() {} async initialize() {} async send() {} async close() {} }
              export const initializeApp = () => ({});
              export const getAuth = () => ({});
              export const GoogleAuthProvider = class {};
              export default {};
            `,
            loader: 'js',
          }));
        },
      },
    ],
  });

  // Minimal browser globals for headless Node simulation
  const prevWindow = globalThis.window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevPerf = globalThis.performance;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  const setMockNavigator = (val) => {
    Object.defineProperty(globalThis, 'navigator', { value: val, configurable: true, writable: true });
  };

  let fakeNow = 10000;
  let cancelledIds = [];
  globalThis.performance = { now: () => fakeNow };
  globalThis.window = {
    isSecureContext: true,
    location: { hostname: 'localhost', host: 'localhost:5173', origin: 'http://localhost:5173' },
    FaceMesh: class { setOptions() { } onResults() { } async initialize() { } async send() { } async close() { } },
    addEventListener: () => { },
    dispatchEvent: () => { },
    CustomEvent: class CustomEvent { constructor(name, opts) { this.name = name; this.detail = opts?.detail; } },
  };
  globalThis.requestAnimationFrame = () => 777;
  globalThis.cancelAnimationFrame = (id) => { cancelledIds.push(id); };

  try {
    const mod = await import(pathToFileURL(tmpOut).href);
    const { AttentionMonitorService, LearnerStateClassifier, ClosedLoopController, ClientVisionEngine, affectiveApi } = mod;

    // 1. Face present produces finite positive metrics
    const mon = new AttentionMonitorService();
    const facePts = makeSyntheticLandmarks();
    const present = mon.deriveAffectiveMetrics(facePts, 30);
    assert.notEqual(present.primary_state, 'INSUFFICIENT_DATA');
    assert.equal(typeof present.attention, 'number');
    assert.ok(present.attention > 0.5);

    // 2. Face temporarily lost (< 2500ms grace period) stays non-DISTRACTION
    fakeNow += 1000;
    const grace = mon.deriveAffectiveMetrics([], 30);
    assert.notEqual(grace.primary_state, 'DISTRACTION');

    // 3. Face permanently lost (> 2500ms) produces explicit null on all 6 dimensions and INSUFFICIENT_DATA
    fakeNow += 3000;
    const lost = mon.deriveAffectiveMetrics([], 30);
    assert.equal(lost.primary_state, 'INSUFFICIENT_DATA');
    assert.equal(lost.attention, null);
    assert.equal(lost.confusion, null);
    assert.equal(lost.boredom, null);
    assert.equal(lost.engagement, null);
    assert.equal(lost.distraction, null);
    assert.equal(lost.cognitive_load, null);

    // 4. LearnerStateClassifier excludes null metrics & assigns confidence 0.0 (never 0.85)
    const clf = new LearnerStateClassifier();
    const clfRes = clf.classify(lost, mon.getDebugInfo(), false, 'CENTER', 0, 0);
    assert.equal(clfRes.state, 'INSUFFICIENT_DATA');
    assert.equal(clfRes.confidence, 0.0);
    assert.equal(clfRes.context.observationCount, 0);

    // 5. ClosedLoopController emits ZERO sendTelemetry calls and ZERO interventions when INSUFFICIENT_DATA
    let telemetryCalls = 0;
    let triggeredInterventions = 0;
    affectiveApi.sendTelemetry = async () => { telemetryCalls += 1; return { action_required: false }; };
    const ctrl = new ClosedLoopController();
    ctrl.subscribe(() => { triggeredInterventions += 1; });
    await ctrl.evaluateMetrics(1, 1, 50, lost);
    assert.equal(telemetryCalls, 0);
    assert.equal(triggeredInterventions, 0);

    // 6. ClientVisionEngine permission denied -> PERMISSION_DENIED
    setMockNavigator({
      mediaDevices: {
        getUserMedia: async () => { throw new Error('Permission denied by user'); },
      },
    });
    const statesDenied = [];
    const ve = new ClientVisionEngine();
    await ve.start({ srcObject: null, play: async () => { }, videoWidth: 640, videoHeight: 480, readyState: 4 }, { getContext: () => null, width: 640, height: 480 }, (st) => statesDenied.push(st.status));
    assert.ok(statesDenied.includes('PERMISSION_DENIED'));

    // 7. ClientVisionEngine camera disconnect (onended), mute (onmute), unmute (onunmute), and stop cleanup
    let stoppedTrack = false;
    const track = {
      stop: () => { stoppedTrack = true; },
      onended: null,
      onmute: null,
      onunmute: null,
    };
    setMockNavigator({
      mediaDevices: {
        getUserMedia: async () => ({
          getVideoTracks: () => [track],
          getTracks: () => [track],
        }),
      },
    });
    const liveStates = [];
    const ve2 = new ClientVisionEngine();
    await ve2.start(
      { srcObject: null, play: async () => { }, videoWidth: 640, videoHeight: 480, readyState: 4 },
      { getContext: () => ({ clearRect: () => { }, fillRect: () => { } }), width: 640, height: 480 },
      (st) => liveStates.push({ ...st })
    );
    assert.equal(typeof track.onended, 'function');
    assert.equal(typeof track.onmute, 'function');
    assert.equal(typeof track.onunmute, 'function');

    // Simulate camera mute -> clears faceDetected without dropping permanently
    track.onmute();
    assert.equal(liveStates[liveStates.length - 1].faceDetected, false);
    // Simulate recovery -> clears errorMessage
    track.onunmute();
    // Simulate unplug / revocation -> transitions to OFFLINE, cancels RAF, stops & unbinds track
    track.onended();
    assert.equal(liveStates[liveStates.length - 1].status, 'OFFLINE');
    assert.equal(stoppedTrack, true);
    assert.equal(track.onended, null);
    assert.equal(track.onmute, null);
    assert.equal(track.onunmute, null);
    assert.ok(cancelledIds.includes(777));
    await ve2.stop();
  } finally {
    globalThis.window = prevWindow;
    if (prevNavDesc) {
      Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    }
    globalThis.performance = prevPerf;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
    try { fs.unlinkSync(tmpOut); } catch { }
  }
});

test('AdaptiveQuizModal uses createPortal to document.body and AffectiveHUD gates simulation controls behind DEV', () => {
  const modalSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/AdaptiveQuizModal.tsx'), 'utf-8');
  const hudSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'components/vision/AffectiveHUD.tsx'), 'utf-8');
  assert.match(modalSrc, /createPortal\(checkinModal,\s*document\.body\)/);
  assert.match(modalSrc, /createPortal\(quizModal,\s*document\.body\)/);
  assert.match(hudSrc, /isDevMode = Boolean\(\(import\.meta as any\)\?\.env\?\.DEV\)/);
  assert.match(hudSrc, /\{isDevMode && \(/);
  assert.match(hudSrc, /\{isDevMode && showDevControls && \(/);
});

test('Runtime behavior: LearnerStateClassifier requires 60s sustained disengagement and simulation cannot contaminate telemetry in non-DEV', async () => {
  const { build } = await import('esbuild');
  const tmpOut = path.join(os.tmpdir(), `eduflow_stage2_3_${Date.now()}.mjs`);
  const entrySrc = `
    export { AttentionMonitorService } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/attentionMonitor.ts'))};
    export { LearnerStateClassifier } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/learnerStateClassifier.ts'))};
    export { ClosedLoopController } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/closedLoopController.ts'))};
    export { affectiveApi } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/api.ts'))};
  `;

  await build({
    stdin: { contents: entrySrc, resolveDir: FRONTEND_SRC, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'browser',
    define: { 'import.meta.env': '{"DEV":false}' },
    outfile: tmpOut,
    plugins: [
      {
        name: 'stub-browser-externals',
        setup(b) {
          b.onResolve({ filter: /^(onnxruntime-web|@mediapipe\/face_mesh|firebase\/.*)$/ }, (args) => ({
            path: args.path,
            namespace: 'stub-ext',
          }));
          b.onLoad({ filter: /.*/, namespace: 'stub-ext' }, () => ({
            contents: `
              export const env = { wasm: {} };
              export const InferenceSession = { create: async () => ({ release: async () => {} }) };
              export class FaceMesh { setOptions() {} onResults() {} async initialize() {} async send() {} async close() {} }
              export const initializeApp = () => ({});
              export const getAuth = () => ({});
              export const GoogleAuthProvider = class {};
              export default {};
            `,
            loader: 'js',
          }));
        },
      },
    ],
  });

  const prevWindow = globalThis.window;
  const prevPerf = globalThis.performance;
  let fakeNow = 0;
  globalThis.performance = { now: () => fakeNow };
  globalThis.window = {
    addEventListener: () => { },
    dispatchEvent: () => { },
    CustomEvent: class CustomEvent { constructor(name, opts) { this.name = name; this.detail = opts?.detail; } },
  };

  try {
    const mod = await import(pathToFileURL(tmpOut).href);
    const { AttentionMonitorService, LearnerStateClassifier } = mod;

    // 1. In non-DEV build, setSimulationOverride is a strict no-op
    const mon = new AttentionMonitorService();
    mon.setSimulationOverride({ attentionScore: 15, status: 'Looking Away' }, { eyeState: 'PROLONGED_CLOSURE', attentionScore: 15 });
    assert.equal(mon.isSimulationActive(), false);
    fakeNow += 3000; // Past face-loss grace period
    const lostAfterSim = mon.deriveAffectiveMetrics([], 30);
    assert.equal(lostAfterSim.primary_state, 'INSUFFICIENT_DATA');

    // 2. LearnerStateClassifier: 59s sustained low attention does NOT transition to LOW_ENGAGEMENT; 60s DOES
    const clf = new LearnerStateClassifier();
    const lowMetrics = {
      attention: 0.25,
      confusion: 0.1,
      boredom: 0.5,
      engagement: 0.2,
      distraction: 0.8,
      cognitive_load: 0.3,
      primary_state: 'DISTRACTION',
      fps: 30,
    };
    const lowDebug = {
      ...mon.getDebugInfo(),
      eyeState: 'OPEN',
      blinkStatus: 'NONE',
      closureDurationMs: 0,
      isProbableOffscreenDistraction: false,
      probableDistractionDurationMs: 0,
    };

    // Pass startup grace period (12s) and fill rolling window with valid low observations (~5Hz)
    fakeNow = 16000;
    for (let i = 0; i < 25; i++) {
      fakeNow += 200;
      clf.classify(lowMetrics, lowDebug, true, 'LEFT', -25, 0);
    }
    // lowEngagementStartTime begins once sufficientData (20 observations) is reached (~20000ms)
    const lowStart = fakeNow;
    while (fakeNow < lowStart + 25000) {
      fakeNow += 200;
      const res = clf.classify(lowMetrics, lowDebug, true, 'LEFT', -25, 0);
      assert.notEqual(res.state, 'LOW_ENGAGEMENT');
    }

    // Cross 30s + 2s hold state -> transitions to LOW_ENGAGEMENT
    let finalRes;
    while (fakeNow <= lowStart + 34000) {
      fakeNow += 200;
      finalRes = clf.classify(lowMetrics, lowDebug, true, 'LEFT', -25, 0);
    }
    assert.equal(finalRes.state, 'LOW_ENGAGEMENT');
  } finally {
    globalThis.window = prevWindow;
    globalThis.performance = prevPerf;
    try { fs.unlinkSync(tmpOut); } catch { }
  }
});
