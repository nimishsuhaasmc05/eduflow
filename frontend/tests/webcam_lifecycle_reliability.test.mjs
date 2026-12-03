import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FRONTEND_SRC = path.resolve(process.cwd(), 'src');

async function bundleServices() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(os.tmpdir(), `eduflow_lifecycle_${Date.now()}.mjs`);

  const entrySrc = `
    export { ClientVisionEngine } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/visionEngine.ts'))};
    export { ClosedLoopController } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/closedLoopController.ts'))};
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

  return tmpOut;
}

test('Static lifecycle guarantees: devicechange, visibilitychange, recoveryPrompt, and cleanup', () => {
  const ve = fs.readFileSync(path.join(FRONTEND_SRC, 'services/visionEngine.ts'), 'utf-8');
  const ac = fs.readFileSync(path.join(FRONTEND_SRC, 'context/AffectiveContext.tsx'), 'utf-8');
  const lp = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/LearningPlayer.tsx'), 'utf-8');
  const wm = fs.readFileSync(path.join(FRONTEND_SRC, 'components/vision/WebcamMonitor.tsx'), 'utf-8');
  const cc = fs.readFileSync(path.join(FRONTEND_SRC, 'services/closedLoopController.ts'), 'utf-8');

  assert.match(ve, /attachDeviceMonitor/);
  assert.match(ve, /detachDeviceMonitor/);
  assert.match(ve, /handleDeviceChange/);
  assert.match(ve, /setTabHidden/);
  assert.match(ve, /runGeneration/);
  // handleDeviceChange must never auto-call start()
  const hdcBody = ve.slice(ve.indexOf('async handleDeviceChange'), ve.indexOf('public setTabHidden'));
  assert.doesNotMatch(hdcBody, /this\.start\(/);
  assert.doesNotMatch(hdcBody, /getUserMedia/);

  assert.match(ac, /visibilitychange/);
  assert.match(ac, /document\.removeEventListener\('visibilitychange'/);
  assert.match(ac, /visionEngineRef\.current\?\.dispose\(\)/);
  assert.match(ac, /closedLoopController\.cleanup\(\)/);

  assert.match(lp, /document\.visibilityState === 'hidden'/);
  assert.match(lp, /isMountedRef\.current/);

  assert.match(wm, /recoveryPrompt/);
  assert.match(wm, /Resume Camera/);

  assert.match(cc, /public cleanup\(\)/);
  assert.match(cc, /clearTimeout\(this\.outcomeTimerId\)/);
});

test('Runtime: devicechange disconnect/reconnect prompts recovery without auto-starting & cleans listener', async () => {
  const tmpOut = await bundleServices();
  const prevWindow = globalThis.window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevPerf = globalThis.performance;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  const deviceListeners = new Set();
  let getUserMediaCount = 0;
  let trackStoppedCount = 0;
  let devicesList = [{ kind: 'videoinput', deviceId: 'cam-1', label: 'USB Cam' }];

  const mockTrack = {
    readyState: 'live',
    onended: null,
    onmute: null,
    onunmute: null,
    stop: () => {
      mockTrack.readyState = 'ended';
      trackStoppedCount++;
    },
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: {
      mediaDevices: {
        getUserMedia: async () => {
          getUserMediaCount++;
          mockTrack.readyState = 'live';
          return {
            getVideoTracks: () => [mockTrack],
            getTracks: () => [mockTrack],
          };
        },
        enumerateDevices: async () => devicesList,
        addEventListener: (ev, fn) => {
          if (ev === 'devicechange') deviceListeners.add(fn);
        },
        removeEventListener: (ev, fn) => {
          if (ev === 'devicechange') deviceListeners.delete(fn);
        },
      },
    },
  });

  globalThis.performance = { now: () => 1000 };
  globalThis.window = {
    isSecureContext: true,
    location: { hostname: 'localhost', host: 'localhost:5173', origin: 'http://localhost:5173' },
    FaceMesh: class {
      setOptions() {}
      onResults() {}
      async initialize() {}
      async send() {}
      async close() {}
    },
    addEventListener: () => {},
    dispatchEvent: () => {},
    CustomEvent: class CustomEvent {
      constructor(name, opts) {
        this.name = name;
        this.detail = opts?.detail;
      }
    },
  };
  globalThis.requestAnimationFrame = () => 101;
  globalThis.cancelAnimationFrame = () => {};

  try {
    const { ClientVisionEngine } = await import(pathToFileURL(tmpOut).href);
    const engine = new ClientVisionEngine();
    const states = [];

    const mockVideo = { readyState: 2, videoWidth: 640, videoHeight: 480, srcObject: null, play: async () => {} };
    const mockCanvas = { width: 640, height: 480, getContext: () => ({ clearRect: () => {} }) };

    // Attaching twice should only register 1 listener
    engine.attachDeviceMonitor((s) => states.push({ ...s }));
    engine.attachDeviceMonitor((s) => states.push({ ...s }));
    assert.equal(deviceListeners.size, 1);

    await engine.start(mockVideo, mockCanvas, (s) => states.push({ ...s }));
    assert.equal(getUserMediaCount, 1);
    assert.equal(states.at(-1).status, 'CONNECTED');

    // Simulate camera unplug via devicechange
    devicesList = [];
    for (const fn of deviceListeners) fn();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(states.at(-1).status, 'OFFLINE');
    assert.equal(states.at(-1).cameraAvailable, false);
    assert.ok(trackStoppedCount >= 1);

    // Simulate camera reconnect via devicechange -> recoveryPrompt shown, NO auto getUserMedia
    devicesList = [{ kind: 'videoinput', deviceId: 'cam-1', label: 'USB Cam' }];
    for (const fn of deviceListeners) fn();
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(states.at(-1).status, 'OFFLINE');
    assert.equal(states.at(-1).cameraAvailable, true);
    assert.match(states.at(-1).recoveryPrompt || '', /Click Start Camera/i);
    assert.equal(getUserMediaCount, 1, 'Camera must NEVER auto-restart without explicit student action');

    await engine.dispose();
    assert.equal(deviceListeners.size, 0, 'dispose() must remove devicechange listener');
  } finally {
    globalThis.window = prevWindow;
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    globalThis.performance = prevPerf;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
    fs.rmSync(tmpOut, { force: true });
  }
});

test('Runtime: stale async start() cancelled by stop() releases tracks and does not connect', async () => {
  const tmpOut = await bundleServices();
  const prevWindow = globalThis.window;
  const prevNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
  const prevPerf = globalThis.performance;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevCaf = globalThis.cancelAnimationFrame;

  let resolveGetUserMedia;
  let staleTrackStopped = 0;

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    writable: true,
    value: {
      mediaDevices: {
        getUserMedia: () =>
          new Promise((resolve) => {
            resolveGetUserMedia = resolve;
          }),
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    },
  });

  globalThis.performance = { now: () => 1000 };
  globalThis.window = {
    isSecureContext: true,
    location: { hostname: 'localhost', host: 'localhost:5173', origin: 'http://localhost:5173' },
    FaceMesh: class {
      setOptions() {}
      onResults() {}
      async initialize() {}
      async send() {}
      async close() {}
    },
    addEventListener: () => {},
    dispatchEvent: () => {},
    CustomEvent: class CustomEvent {
      constructor(name, opts) {
        this.name = name;
        this.detail = opts?.detail;
      }
    },
  };
  globalThis.requestAnimationFrame = () => 102;
  globalThis.cancelAnimationFrame = () => {};

  try {
    const { ClientVisionEngine } = await import(pathToFileURL(tmpOut).href);
    const engine = new ClientVisionEngine();
    const states = [];
    const mockVideo = { readyState: 2, videoWidth: 640, videoHeight: 480, srcObject: null, play: async () => {} };
    const mockCanvas = { width: 640, height: 480, getContext: () => ({ clearRect: () => {} }) };

    const startPromise = engine.start(mockVideo, mockCanvas, (s) => states.push({ ...s }));
    await engine.stop();

    // Now resolve the stale getUserMedia after stop()
    resolveGetUserMedia({
      getVideoTracks: () => [{ stop: () => staleTrackStopped++ }],
      getTracks: () => [{ stop: () => staleTrackStopped++ }],
    });
    await startPromise;

    assert.ok(staleTrackStopped >= 1, 'Stale MediaStream track must be stopped immediately');
    assert.ok(!states.some((s) => s.status === 'CONNECTED'), 'Cancelled start() must never reach CONNECTED');
  } finally {
    globalThis.window = prevWindow;
    if (prevNavDesc) Object.defineProperty(globalThis, 'navigator', prevNavDesc);
    globalThis.performance = prevPerf;
    globalThis.requestAnimationFrame = prevRaf;
    globalThis.cancelAnimationFrame = prevCaf;
    fs.rmSync(tmpOut, { force: true });
  }
});

test('Runtime: ClosedLoopController ignores hidden tabs and cleanup() cancels timers & in-flight notifies', async () => {
  const tmpOut = await bundleServices();
  const prevWindow = globalThis.window;
  const prevDoc = globalThis.document;

  globalThis.window = {
    location: { hostname: 'localhost', host: 'localhost:5173', origin: 'http://localhost:5173', href: 'http://localhost:5173/' },
    addEventListener: () => {},
    dispatchEvent: () => {},
    CustomEvent: class CustomEvent {
      constructor(name, opts) {
        this.name = name;
        this.detail = opts?.detail;
      }
    },
  };

  let visState = 'hidden';
  globalThis.document = {
    get visibilityState() {
      return visState;
    },
  };

  try {
    const { ClosedLoopController, affectiveApi } = await import(pathToFileURL(tmpOut).href);
    const ctrl = new ClosedLoopController();

    let telemetryCalls = 0;
    let resolveTelemetry;
    affectiveApi.sendTelemetry = () => {
      telemetryCalls++;
      return new Promise((resolve) => {
        resolveTelemetry = resolve;
      });
    };

    const validMetrics = {
      attention: 0.4,
      confusion: 0.2,
      boredom: 0.1,
      engagement: 0.4,
      distraction: 0.6,
      cognitive_load: 0.3,
      primary_state: 'DISTRACTION',
      fps: 30,
    };

    // Hidden tab -> zero telemetry calls
    await ctrl.evaluateMetrics(1, 1, 10, validMetrics);
    assert.equal(telemetryCalls, 0);

    // Visible tab -> in-flight telemetry cancelled by cleanup()
    visState = 'visible';
    let notified = 0;
    ctrl.subscribe(() => notified++);

    const evalPromise = ctrl.evaluateMetrics(1, 1, 10, validMetrics);
    assert.equal(telemetryCalls, 1);

    ctrl.cleanup();
    resolveTelemetry({ action_required: true, intervention_type: 'MICRO_QUIZ', message: 'Check-in' });
    await evalPromise;

    assert.equal(notified, 0, 'cleanup() must prevent stale in-flight telemetry from notifying listeners');
    assert.equal(ctrl.getActiveInterventionId(), null);
  } finally {
    globalThis.window = prevWindow;
    globalThis.document = prevDoc;
    fs.rmSync(tmpOut, { force: true });
  }
});
