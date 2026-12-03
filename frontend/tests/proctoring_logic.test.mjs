import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

// Transpile useProctoringMonitor.ts in-memory to test pure logic & inspect lifecycle cleanup
const hookPath = path.resolve(process.cwd(), 'src/hooks/useProctoringMonitor.ts');
const source = fs.readFileSync(hookPath, 'utf-8');

// Extract pure exported constants/functions without React runtime dependencies
const pureSnippet = source
  .replace(/import .*?;\r?\n/g, '')
  .split('interface UseProctoringMonitorOptions')[0];

const transpiled = ts.transpileModule(pureSnippet, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;

const modUrl = `data:text/javascript;base64,${Buffer.from(transpiled).toString('base64')}`;
const mod = await import(modUrl);

test('continuous zero-face detection triggers FACE_NOT_VISIBLE after 4s threshold', () => {
  let state = { faceAbsentSince: null, multiFaceSince: null };

  // t=0ms: faceCount=0 starts timer
  let res = mod.evaluateFacePresenceTick(state, 0, 1000);
  state = res.nextState;
  assert.equal(res.triggeredEvent, null);

  // t=3500ms: still below 4000ms
  res = mod.evaluateFacePresenceTick(state, 0, 4500);
  state = res.nextState;
  assert.equal(res.triggeredEvent, null);

  // t=4000ms: continuous zero-face triggers FACE_NOT_VISIBLE
  res = mod.evaluateFacePresenceTick(state, 0, 5000);
  assert.deepEqual(res.triggeredEvent, {
    eventType: 'FACE_NOT_VISIBLE',
    durationSeconds: 4,
  });
});

test('continuous multiple-face detection triggers MULTIPLE_FACES after 2s threshold', () => {
  let state = { faceAbsentSince: null, multiFaceSince: null };

  let res = mod.evaluateFacePresenceTick(state, 2, 1000);
  state = res.nextState;
  assert.equal(res.triggeredEvent, null);

  res = mod.evaluateFacePresenceTick(state, 2, 2500);
  state = res.nextState;
  assert.equal(res.triggeredEvent, null);

  res = mod.evaluateFacePresenceTick(state, 2, 3000);
  assert.deepEqual(res.triggeredEvent, {
    eventType: 'MULTIPLE_FACES',
    durationSeconds: 2,
  });
});

test('returning to 1 face resets absence and multi-face timers', () => {
  let state = { faceAbsentSince: 1000, multiFaceSince: null };
  const res = mod.evaluateFacePresenceTick(state, 1, 3500);
  assert.deepEqual(res.nextState, { faceAbsentSince: null, multiFaceSince: null });
  assert.equal(res.triggeredEvent, null);
});

test('cooldown suppresses duplicate events within window and allows after window', () => {
  const lastSent = {};
  assert.equal(mod.shouldEmitWithCooldown(lastSent, 'FACE_NOT_VISIBLE', 20000), true);
  lastSent['FACE_NOT_VISIBLE'] = 20000;
  // Within 10s cooldown -> suppressed
  assert.equal(mod.shouldEmitWithCooldown(lastSent, 'FACE_NOT_VISIBLE', 25000), false);
  // At 10s -> allowed
  assert.equal(mod.shouldEmitWithCooldown(lastSent, 'FACE_NOT_VISIBLE', 30000), true);
});

test('useProctoringMonitor cleans up interval, timeouts, tracks, and FaceMesh on stop/unmount', () => {
  assert.match(source, /clearInterval\(faceIntervalRef\.current\)/);
  assert.match(source, /clearTimeout\(focusTimerRef\.current\)/);
  assert.match(source, /clearTimeout\(tabTimerRef\.current\)/);
  assert.match(source, /track\.stop\(\)/);
  assert.match(source, /faceMeshRef\.current\.close\(\)/);
  assert.match(source, /await stopGlobalAffectiveWebcam\(\)/);
});
