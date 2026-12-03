import React, { useEffect, useState, useCallback } from 'react';
import {
  Camera,
  ShieldCheck,
  RotateCcw,
  Square,
  AlertTriangle,
  Activity,
  Eye,
  Cpu,
  CheckCircle2,
  XCircle,
} from 'lucide-react';
import { WebcamMonitor } from '../components/vision/WebcamMonitor';
import { useAffective } from '../context/AffectiveContext';
import { attentionMonitor } from '../services/attentionMonitor';
import { learnerStateClassifier } from '../services/learnerStateClassifier';
import {
  QA_TARGETS,
  shadowQaDiagnostics,
  ShadowQaSnapshot,
} from '../services/shadowQaDiagnostics';

const LEVEL_SHORT = ['VL', 'L', 'H', 'VH'] as const;

function statusPillClass(status: string): string {
  switch (status) {
    case 'CONNECTED':
    case 'READY':
    case 'SUCCESS':
      return 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30';
    case 'INITIALIZING':
    case 'INSUFFICIENT_DATA':
    case 'NO_FACE':
      return 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30';
    case 'PERMISSION_DENIED':
    case 'ERROR':
    case 'INSECURE_CONTEXT':
      return 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
    default:
      return 'bg-stone-500/15 text-[#5C6660] dark:text-[#A39B8E] border-[#D5C5AE] dark:border-[#2C312E]';
  }
}

export const DevShadowQaPage: React.FC = () => {
  const {
    metrics,
    landmarks,
    status: webcamStatus,
    fps,
    faceDetected,
    cameraAvailable,
    errorMessage,
    recoveryPrompt,
    isTabHidden,
    affectNetStatus = 'UNINITIALIZED',
    candidateCExpanded,
    candidateEExpanded,
    candidateCExpandedStatus = 'UNINITIALIZED',
    candidateEExpandedStatus = 'UNINITIALIZED',
    stopWebcam,
  } = useAffective();

  const [snapshot, setSnapshot] = useState<ShadowQaSnapshot>(() =>
    shadowQaDiagnostics.getSnapshot()
  );
  const [isResetting, setIsResetting] = useState(false);

  const debug = attentionMonitor.getDebugInfo();
  const attention = attentionMonitor.computeMetrics(landmarks, metrics.fps);
  const productionState = learnerStateClassifier.classify(
    metrics,
    debug,
    attention.isFaceDetected,
    attention.gazeDirection,
    attention.headPose.yaw,
    attention.headPose.pitch
  );
  const productionHasMeasurement =
    webcamStatus === 'CONNECTED' &&
    !isTabHidden &&
    metrics.primary_state !== 'INSUFFICIENT_DATA' &&
    metrics.attention !== null;

  useEffect(() => {
    const next = shadowQaDiagnostics.recordObservation({
      sessionId: shadowQaDiagnostics.getSessionId(),
      webcamStatus,
      faceDetected,
      isTabHidden,
      errorMessage,
      productionHasMeasurement,
      affectNetStatus,
      candidateCExpandedStatus,
      candidateEExpandedStatus,
      candidateCExpanded: candidateCExpanded ?? null,
      candidateEExpanded: candidateEExpanded ?? null,
    });
    setSnapshot(next);
  }, [
    webcamStatus,
    faceDetected,
    isTabHidden,
    errorMessage,
    productionHasMeasurement,
    affectNetStatus,
    candidateCExpandedStatus,
    candidateEExpandedStatus,
    candidateCExpanded,
    candidateEExpanded,
  ]);

  const handleResetAndEndSession = useCallback(async () => {
    setIsResetting(true);
    try {
      await stopWebcam();
      const fresh = shadowQaDiagnostics.resetSession();
      setSnapshot(fresh);
    } finally {
      setIsResetting(false);
    }
  }, [stopWebcam]);

  const cReady = candidateCExpandedStatus === 'READY';
  const eReady = candidateEExpandedStatus === 'READY';
  const disagreementRate =
    snapshot.comparison.comparedWindows > 0
      ? ((snapshot.comparison.anyDimensionDisagreements / snapshot.comparison.comparedWindows) * 100).toFixed(1)
      : '0.0';

  return (
    <div className="min-h-screen bg-[#F4EBDD] dark:bg-[#121413] text-[#2D3632] dark:text-[#E5DCCD] p-4 sm:p-6 lg:p-8 font-sans">
      <div className="max-w-7xl mx-auto space-y-6">
        {/* Header & Privacy Banner */}
        <header className="rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] p-5 shadow-sm flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-bold uppercase tracking-wider bg-[#E76F45]/15 text-[#E76F45] dark:bg-[#E6A65D]/15 dark:text-[#E6A65D] border border-[#E76F45]/30 dark:border-[#E6A65D]/30">
                Developer-Only QA
              </span>
              <span className="px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-stone-500/10 text-[#5C6660] dark:text-[#A39B8E] border border-[#D5C5AE] dark:border-[#2C312E]">
                Session #{snapshot.sessionId} · Shadow-Only
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight">
              Physical Webcam QA &amp; Shadow Challenger Diagnostics
            </h1>
            <p className="text-xs sm:text-sm text-[#5C6660] dark:text-[#A39B8E] flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>
                100% browser-local QA session. No raw frames, video, face crops, or embeddings are uploaded or stored.
                Outputs are observable behavioural estimates (unverified, non-diagnostic) and never alter learner-facing behavior.
              </span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => void stopWebcam()}
              disabled={webcamStatus === 'OFFLINE' || isResetting}
              className="px-3.5 py-2 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#F4EBDD] dark:bg-[#121413] text-xs font-semibold flex items-center gap-1.5 hover:opacity-90 disabled:opacity-40"
            >
              <Square className="w-3.5 h-3.5" />
              Stop Camera
            </button>
            <button
              type="button"
              onClick={() => void handleResetAndEndSession()}
              disabled={isResetting}
              className="px-3.5 py-2 rounded-xl bg-[#E76F45] dark:bg-[#E6A65D] text-[#FAF6EE] dark:text-[#121413] text-xs font-bold flex items-center gap-1.5 hover:opacity-90 disabled:opacity-50"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset / End Session
            </button>
          </div>
        </header>

        {/* Camera Monitor + Pipeline Readiness */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
                <Camera className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                Webcam Sensor
              </h2>
              <span className={`px-2 py-0.5 rounded-full text-[11px] font-mono border ${statusPillClass(webcamStatus)}`}>
                {webcamStatus}
              </span>
            </div>
            <WebcamMonitor />
            {recoveryPrompt && (
              <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/20 rounded-lg px-3 py-2">
                {recoveryPrompt}
              </p>
            )}
            {errorMessage && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-2 flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                <span>{errorMessage}</span>
              </p>
            )}
          </div>

          <div className="lg:col-span-7 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
              <Cpu className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              Camera, Sequence &amp; Model Readiness
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Camera Hardware</div>
                <div className="font-mono font-bold mt-1">
                  {cameraAvailable ? 'AVAILABLE' : 'UNAVAILABLE'} ({fps} FPS)
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Face &amp; Tab State</div>
                <div className="font-mono font-bold mt-1">
                  {isTabHidden ? 'TAB_HIDDEN' : faceDetected ? 'FACE_VISIBLE' : 'FACE_LOST'}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Sequence Buffer (min 10)</div>
                <div className="font-mono font-bold mt-1">
                  C: {candidateCExpanded?.valid_frames ?? 0}/50 · E: {candidateEExpanded?.valid_frames ?? 0}/50
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Production Heuristic</div>
                <div className="font-mono font-bold mt-1 flex items-center gap-1">
                  {productionHasMeasurement ? (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <XCircle className="w-3.5 h-3.5 text-amber-500" />
                  )}
                  <span>{productionHasMeasurement ? 'ACTIVE' : 'INSUFFICIENT_DATA'}</span>
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Cand C v2a Expanded</div>
                <div className="font-mono font-bold mt-1">
                  {candidateCExpandedStatus} {cReady ? '(READY)' : ''}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Cand E Smooth Ord Exp</div>
                <div className="font-mono font-bold mt-1">
                  {candidateEExpandedStatus} {eReady ? '(READY)' : ''}
                </div>
              </div>
            </div>

            <div className="text-xs text-[#5C6660] dark:text-[#A39B8E] flex flex-wrap items-center gap-4 pt-1">
              <span>AffectNet Backbone: <strong className="font-mono">{affectNetStatus}</strong></span>
              <span>
                Session Errors: <strong className="font-mono">
                  C={snapshot.inferenceErrors.candidateCExpanded}, E={snapshot.inferenceErrors.candidateEExpanded},
                  Backbone={snapshot.inferenceErrors.affectNet}, Cam={snapshot.inferenceErrors.camera}
                </strong>
              </span>
              {snapshot.inferenceErrors.lastError && (
                <span className="text-rose-600 dark:text-rose-400 font-mono">
                  Last Error: {snapshot.inferenceErrors.lastError}
                </span>
              )}
            </div>
          </div>
        </section>

        {/* Three-Path Side-by-Side Comparison */}
        <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          {/* 1. Production Path */}
          <div className="rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Eye className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                Production Reference Path
              </h3>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${statusPillClass(productionHasMeasurement ? 'SUCCESS' : 'INSUFFICIENT_DATA')}`}>
                {productionHasMeasurement ? productionState.state : 'INSUFFICIENT_DATA'}
              </span>
            </div>
            <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
              Rule-based MediaPipe attention &amp; learner state classifier (learner-facing, isolated from shadow challengers).
            </p>
            <div className="space-y-1.5 text-xs font-mono">
              <div className="flex justify-between">
                <span>Primary State:</span>
                <strong>{metrics.primary_state}</strong>
              </div>
              <div className="flex justify-between">
                <span>Attention / Engagement:</span>
                <span>{metrics.attention ?? '—'} / {metrics.engagement ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span>Confusion / Boredom:</span>
                <span>{metrics.confusion ?? '—'} / {metrics.boredom ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span>Distraction / Eye:</span>
                <span>{metrics.distraction ?? '—'} / {debug.eyeState}</span>
              </div>
            </div>
          </div>

          {/* 2. Candidate C v2a Expanded */}
          <div className="rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Candidate C v2a Expanded</h3>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${statusPillClass(candidateCExpanded?.status ?? 'UNINITIALIZED')}`}>
                {candidateCExpanded?.status ?? 'UNINITIALIZED'}
              </span>
            </div>
            <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
              Shadow multiclass logistic fusion · <span className="font-mono">UNCALIBRATED_INDEPENDENT</span> (no abstention gate).
            </p>
            <div className="space-y-2 text-xs">
              {QA_TARGETS.map((t) => {
                const st = candidateCExpanded?.states[t];
                return (
                  <div key={t} className="flex items-center justify-between font-mono border-b border-[#D5C5AE]/40 dark:border-[#2C312E]/60 pb-1">
                    <span>{t}</span>
                    <span>
                      {candidateCExpanded?.status === 'SUCCESS' && st
                        ? `${st.label} (L${st.level})`
                        : 'Unknown / Insufficient'}
                    </span>
                  </div>
                );
              })}
              <div className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] pt-1">
                Latency: {candidateCExpanded?.latency_ms ?? 0} ms · Valid: {candidateCExpanded?.valid_frames ?? 0}/50
              </div>
            </div>
          </div>

          {/* 3. Candidate E Smooth Ord Expanded */}
          <div className="rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">Candidate E Smooth Ord Exp</h3>
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono border ${statusPillClass(candidateEExpanded?.status ?? 'UNINITIALIZED')}`}>
                {candidateEExpanded?.status ?? 'UNINITIALIZED'}
              </span>
            </div>
            <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">
              Shadow ordinal thresholds · <span className="font-mono">ORDINAL_UNCERTAIN_SHADOW</span> (supports <span className="font-mono">cov_75_tau</span> abstention).
            </p>
            <div className="space-y-2 text-xs">
              {QA_TARGETS.map((t) => {
                const st = candidateEExpanded?.states[t];
                return (
                  <div key={t} className="flex items-center justify-between font-mono border-b border-[#D5C5AE]/40 dark:border-[#2C312E]/60 pb-1">
                    <span>{t}</span>
                    <span className="flex items-center gap-1.5">
                      {candidateEExpanded?.status === 'SUCCESS' && st ? (
                        <>
                          <span>{st.label} (L{st.level})</span>
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-stone-500/15">
                            {st.isUncertain ? 'UNCERTAIN' : `p=${st.confidence.toFixed(2)}`}
                          </span>
                        </>
                      ) : (
                        <span>Unknown / Insufficient</span>
                      )}
                    </span>
                  </div>
                );
              })}
              <div className="text-[11px] font-mono text-[#5C6660] dark:text-[#A39B8E] pt-1">
                Uncertain: {candidateEExpanded?.uncertain_count ?? 4}/4 · Latency: {candidateEExpanded?.latency_ms ?? 0} ms
              </div>
            </div>
          </div>
        </section>

        {/* Session Comparison Diagnostics & Lifecycle Log */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 space-y-4">
            <h2 className="text-sm font-bold uppercase tracking-wider flex items-center gap-2">
              <Activity className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              Session Comparison Diagnostics
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
              <div className="p-2.5 rounded-lg bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">Valid Windows</div>
                <div className="font-bold mt-0.5">
                  C:{snapshot.validInferenceWindows.candidateCExpanded} · E:{snapshot.validInferenceWindows.candidateEExpanded}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">Insufficient/NoFace</div>
                <div className="font-bold mt-0.5">
                  C:{snapshot.insufficientDataWindows.candidateCExpanded} · E:{snapshot.insufficientDataWindows.candidateEExpanded}
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">Face-Loss Events</div>
                <div className="font-bold mt-0.5">{snapshot.faceLossEvents}</div>
              </div>
              <div className="p-2.5 rounded-lg bg-[#F4EBDD]/60 dark:bg-[#121413]/60">
                <div className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">C vs E Disagreement</div>
                <div className="font-bold mt-0.5">
                  {disagreementRate}% ({snapshot.comparison.anyDimensionDisagreements}/{snapshot.comparison.comparedWindows})
                </div>
              </div>
            </div>

            <div className="text-xs font-mono space-y-1">
              <div className="text-[#5C6660] dark:text-[#A39B8E]">
                Latency (mean / max ms): C={snapshot.latency.candidateCExpanded.meanMs.toFixed(2)}/{snapshot.latency.candidateCExpanded.maxMs.toFixed(2)} · E={snapshot.latency.candidateEExpanded.meanMs.toFixed(2)}/{snapshot.latency.candidateEExpanded.maxMs.toFixed(2)}
              </div>
              <div className="text-[#5C6660] dark:text-[#A39B8E]">
                Versions: C={snapshot.modelVersions.candidateCExpanded ?? 'n/a'} · E={snapshot.modelVersions.candidateEExpanded ?? 'n/a'} · OOD(z&gt;4): C={snapshot.oodWindows.candidateCExpanded}, E={snapshot.oodWindows.candidateEExpanded} · Flips: C={snapshot.consecutiveFlips.candidateCExpanded}, E={snapshot.consecutiveFlips.candidateEExpanded} · E Abstain(any): {snapshot.validInferenceWindows.candidateEExpanded > 0 ? ((snapshot.abstention.candidateEAnyUncertainWindows / snapshot.validInferenceWindows.candidateEExpanded) * 100).toFixed(1) : '0.0'}%
              </div>
              <div className="overflow-x-auto pt-2">
                <table className="w-full text-left border-collapse text-[11px]">
                  <thead>
                    <tr className="border-b border-[#D5C5AE] dark:border-[#2C312E] text-[#5C6660] dark:text-[#A39B8E]">
                      <th className="py-1 pr-2">Dimension</th>
                      <th className="py-1 pr-2">Disagreements</th>
                      <th className="py-1 pr-2">Cand C [{LEVEL_SHORT.join('/')}]</th>
                      <th className="py-1">Cand E [{LEVEL_SHORT.join('/')}] (Uncert)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {QA_TARGETS.map((t) => (
                      <tr key={t} className="border-b border-[#D5C5AE]/40 dark:border-[#2C312E]/40">
                        <td className="py-1 pr-2 font-semibold">{t}</td>
                        <td className="py-1 pr-2">{snapshot.comparison.perTargetDisagreements[t]}</td>
                        <td className="py-1 pr-2">[{snapshot.distributions.candidateCExpanded[t].join(', ')}]</td>
                        <td className="py-1">
                          [{snapshot.distributions.candidateEExpanded[t].join(', ')}] ({snapshot.distributions.candidateEUncertainCounts[t]})
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="lg:col-span-5 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] p-4 space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wider">Lifecycle Event Log (In-Memory)</h2>
            <div className="max-h-56 overflow-y-auto space-y-1.5 text-[11px] font-mono">
              {snapshot.lifecycleEvents.length === 0 ? (
                <div className="text-[#5C6660] dark:text-[#A39B8E]">
                  No events recorded yet. Click Start Camera inside the Webcam Sensor to begin QA.
                </div>
              ) : (
                snapshot.lifecycleEvents.map((ev, idx) => (
                  <div key={`${ev.timestampMs}-${idx}`} className="flex items-start justify-between gap-2 border-b border-[#D5C5AE]/30 dark:border-[#2C312E]/40 pb-1">
                    <span className="font-bold">{ev.type}</span>
                    <span className="text-[#5C6660] dark:text-[#A39B8E] text-right">{ev.detail}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
};
