import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import esbuild from 'esbuild';

async function loadTsModule(relPath) {
  const abs = path.resolve(process.cwd(), relPath);
  const tmpFile = path.join(os.tmpdir(), `qa_${path.basename(relPath)}_${Date.now()}_${Math.random().toString(36).slice(2)}.mjs`);
  await esbuild.build({
    entryPoints: [abs],
    outfile: tmpFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node20',
  });
  try {
    return await import(pathToFileURL(tmpFile).href);
  } finally {
    try { fs.unlinkSync(tmpFile); } catch {}
  }
}

function makeCPred(status, levels, ts, latency = 1.2) {
  return {
    status,
    model_status: 'RESEARCH_CANDIDATE',
    calibration_status: 'UNCALIBRATED_INDEPENDENT',
    states: {
      Engagement: { level: levels[0], label: 'L', probabilities: [0.25, 0.25, 0.25, 0.25], expectedScore: levels[0], confidence: 0.5 },
      Boredom: { level: levels[1], label: 'L', probabilities: [0.25, 0.25, 0.25, 0.25], expectedScore: levels[1], confidence: 0.5 },
      Confusion: { level: levels[2], label: 'L', probabilities: [0.25, 0.25, 0.25, 0.25], expectedScore: levels[2], confidence: 0.5 },
      Frustration: { level: levels[3], label: 'L', probabilities: [0.25, 0.25, 0.25, 0.25], expectedScore: levels[3], confidence: 0.5 },
    },
    valid_frames: status === 'SUCCESS' ? 50 : 0,
    window_size: 50,
    latency_ms: latency,
    timestamp: ts,
  };
}

function makeEPred(status, levels, uncertainFlags, ts, latency = 1.8) {
  return {
    status,
    model_status: 'RESEARCH_CANDIDATE',
    calibration_status: 'ORDINAL_UNCERTAIN_SHADOW',
    shadowOnly: true,
    states: {
      Engagement: { level: levels[0], label: 'L', probabilities: [0.25, 0.25, 0.25, 0.25], cumulativeProbs: [0.7, 0.4, 0.1], expectedScore: levels[0], confidence: 0.5, isUncertain: uncertainFlags[0], abstentionThreshold: 0.55 },
      Boredom: { level: levels[1], label: 'L', probabilities: [0.25, 0.25, 0.25, 0.25], cumulativeProbs: [0.7, 0.4, 0.1], expectedScore: levels[1], confidence: 0.5, isUncertain: uncertainFlags[1], abstentionThreshold: 0.55 },
      Confusion: { level: levels[2], label: 'L', probabilities: [0.25, 0.25, 0.25, 0.25], cumulativeProbs: [0.7, 0.4, 0.1], expectedScore: levels[2], confidence: 0.5, isUncertain: uncertainFlags[2], abstentionThreshold: 0.55 },
      Frustration: { level: levels[3], label: 'L', probabilities: [0.25, 0.25, 0.25, 0.25], cumulativeProbs: [0.7, 0.4, 0.1], expectedScore: levels[3], confidence: 0.5, isUncertain: uncertainFlags[3], abstentionThreshold: 0.55 },
    },
    uncertain_count: uncertainFlags.filter(Boolean).length,
    valid_frames: status === 'SUCCESS' ? 50 : 0,
    window_size: 50,
    latency_ms: latency,
    timestamp: ts,
  };
}

test('ShadowQaDiagnosticsStore tracks windows, face loss, disagreements, distributions, and stale sessionId', async () => {
  const { ShadowQaDiagnosticsStore } = await loadTsModule('src/services/shadowQaDiagnostics.ts');
  const store = new ShadowQaDiagnosticsStore();
  const sid1 = store.getSessionId();

  // 1. Connected + face detected + valid windows (with disagreement on Boredom)
  store.recordObservation({
    sessionId: sid1,
    webcamStatus: 'CONNECTED',
    faceDetected: true,
    isTabHidden: false,
    errorMessage: null,
    productionHasMeasurement: true,
    affectNetStatus: 'READY',
    candidateCExpandedStatus: 'READY',
    candidateEExpandedStatus: 'READY',
    candidateCExpanded: makeCPred('SUCCESS', [2, 1, 0, 0], 1000, 1.5),
    candidateEExpanded: makeEPred('SUCCESS', [2, 2, 0, 0], [false, true, false, false], 1000, 2.0),
  }, 1000);

  // 2. Face loss transition + INSUFFICIENT_DATA
  store.recordObservation({
    sessionId: sid1,
    webcamStatus: 'CONNECTED',
    faceDetected: false,
    isTabHidden: false,
    errorMessage: null,
    productionHasMeasurement: false,
    affectNetStatus: 'READY',
    candidateCExpandedStatus: 'READY',
    candidateEExpandedStatus: 'READY',
    candidateCExpanded: makeCPred('NO_FACE', [0, 0, 0, 0], 1200, 0),
    candidateEExpanded: makeEPred('NO_FACE', [0, 0, 0, 0], [true, true, true, true], 1200, 0),
  }, 1200);

  const snap = store.getSnapshot();
  assert.equal(snap.validInferenceWindows.candidateCExpanded, 1);
  assert.equal(snap.validInferenceWindows.candidateEExpanded, 1);
  assert.equal(snap.validInferenceWindows.production, 1);
  assert.equal(snap.insufficientDataWindows.candidateCExpanded, 1);
  assert.equal(snap.insufficientDataWindows.candidateEExpanded, 1);
  assert.equal(snap.faceLossEvents, 1);
  assert.equal(snap.comparison.comparedWindows, 1);
  assert.equal(snap.comparison.anyDimensionDisagreements, 1);
  assert.equal(snap.comparison.perTargetDisagreements.Boredom, 1);
  assert.equal(snap.comparison.perTargetDisagreements.Engagement, 0);
  assert.equal(snap.distributions.candidateCExpanded.Engagement[2], 1);
  assert.equal(snap.distributions.candidateEUncertainCounts.Boredom, 1);
  assert.equal(snap.latency.candidateCExpanded.meanMs, 1.5);
  assert.equal(snap.latency.candidateEExpanded.meanMs, 2.0);

  // 3. Reset session and verify stale sid1 observation is ignored
  const resetSnap = store.resetSession(2000);
  assert.equal(resetSnap.sessionId, sid1 + 1);
  assert.equal(resetSnap.validInferenceWindows.candidateCExpanded, 0);
  assert.equal(resetSnap.faceLossEvents, 0);

  const afterStale = store.recordObservation({
    sessionId: sid1,
    webcamStatus: 'CONNECTED',
    faceDetected: true,
    isTabHidden: false,
    errorMessage: null,
    productionHasMeasurement: true,
    affectNetStatus: 'READY',
    candidateCExpandedStatus: 'READY',
    candidateEExpandedStatus: 'READY',
    candidateCExpanded: makeCPred('SUCCESS', [3, 3, 3, 3], 2100, 5.0),
    candidateEExpanded: makeEPred('SUCCESS', [0, 0, 0, 0], [true, true, true, true], 2100, 5.0),
  }, 2100);
  assert.equal(afterStale.validInferenceWindows.candidateCExpanded, 0);
});

test('CandidateCService and CandidateEService reject NaN/Inf in predictFromPooledVectors cleanly', async () => {
  const { CandidateCService } = await loadTsModule('src/services/candidateCService.ts');
  const { CandidateEService } = await loadTsModule('src/services/candidateEService.ts');
  const cBundle = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/models/candidate_c_v2a_expanded_v1_bundle.json'), 'utf8'));
  const eBundle = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'public/models/candidate_e_smooth_ord_expanded_v1_bundle.json'), 'utf8'));

  const cSvc = new CandidateCService();
  const eSvc = new CandidateEService();
  assert.equal(cSvc.initializeFromBundle(cBundle), true);
  assert.equal(eSvc.initializeFromBundle(eBundle), true);

  const badEff = new Array(cBundle.eff_scaler.mean.length).fill(0);
  badEff[0] = Number.NaN;
  const okTemp = new Array(cBundle.temporal_scaler.mean.length).fill(0);

  const cErr = cSvc.predictFromPooledVectors(badEff, okTemp, 50, 1000);
  assert.equal(cErr.status, 'ERROR');

  const eErr = eSvc.predictFromPooledVectors(badEff, okTemp, 50, 1000);
  assert.equal(eErr.status, 'ERROR');
  assert.equal(eErr.uncertain_count, 4);
});
