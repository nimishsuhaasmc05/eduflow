import React, { useState } from 'react';
import { useAffective } from '../../context/AffectiveContext';
import { attentionMonitor } from '../../services/attentionMonitor';
import { learnerStateClassifier } from '../../services/learnerStateClassifier';
import { closedLoopController } from '../../services/closedLoopController';
import { 
  Activity, Eye, Compass, CheckCircle2, AlertCircle, ShieldAlert, 
  ChevronDown, ChevronUp, Sparkles, RotateCcw, Sliders, User, Clock, Check
} from 'lucide-react';

const EYE_STATE_LABELS: Record<string, { label: string; color: string }> = {
  'OPEN':              { label: 'Open',          color: 'text-emerald-400' },
  'PARTIALLY_CLOSED':  { label: 'Partially Open', color: 'text-amber-400' },
  'CLOSED':            { label: 'Closed',        color: 'text-amber-300' },
  'NORMAL_BLINK':      { label: 'Normal Blink',  color: 'text-cyan-400' },
  'PROLONGED_CLOSURE': { label: 'Closed (Long)',  color: 'text-rose-400' },
};

export const AffectiveHUD: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { metrics, landmarks, status: webcamStatus, affectNet, candidateA, candidateB, candidateC, candidateE, affectNetStatus, candidateAStatus, candidateBStatus, candidateCStatus, candidateEStatus } = useAffective();
  const [showDevControls, setShowDevControls] = useState(false);
  const [activeSimulation, setActiveSimulation] = useState<string | null>(null);
  const isDevMode = Boolean((import.meta as any)?.env?.DEV);
  const isSimulated = isDevMode && attentionMonitor.isSimulationActive();
  const isWebcamConnected = webcamStatus === 'CONNECTED';

  // Compute real-time attention & perceptual telemetry
  const attention = attentionMonitor.computeMetrics(landmarks, metrics.fps);
  const debug = attentionMonitor.getDebugInfo();

  // Unified Learner State Classification
  const stateInfo = learnerStateClassifier.classify(
    metrics,
    debug,
    attention.isFaceDetected,
    attention.gazeDirection,
    attention.headPose.yaw,
    attention.headPose.pitch
  );

  const context = stateInfo.context;
  const lastIntervention = closedLoopController.getLastInterventionRecord();

  // Status Badge Logic
  const getLearnerStatusBadge = () => {
    if (!isWebcamConnected) {
      return {
        bg: 'bg-[#242825] text-[#A39B8E] border-[#2C312E]',
        icon: Activity,
        label: 'Camera Off',
      };
    }
    if (!attention.isFaceDetected && debug.faceLostDurationMs > 3000) {
      return {
        bg: 'bg-rose-950/80 text-rose-400 border-rose-800/80',
        icon: ShieldAlert,
        label: 'Face Not Detected',
      };
    }
    if (stateInfo.state === 'FOCUSED') {
      return {
        bg: 'bg-emerald-950/80 text-emerald-400 border-emerald-800/80',
        icon: CheckCircle2,
        label: 'Focused',
      };
    }
    if (stateInfo.state === 'ENGAGED') {
      return {
        bg: 'bg-sky-950/80 text-sky-400 border-sky-800/80',
        icon: CheckCircle2,
        label: 'Engaged',
      };
    }
    if (stateInfo.state === 'INSUFFICIENT_DATA') {
      return {
        bg: 'bg-[#242825] text-[#A39B8E] border-[#2C312E]',
        icon: Activity,
        label: 'Calibrating…',
      };
    }
    if (stateInfo.state === 'NEEDS_SUPPORT') {
      return {
        bg: 'bg-[#E76F45]/15 text-[#E6A65D] border-[#E76F45]/40',
        icon: Sparkles,
        label: 'Needs Support',
      };
    }
    return {
      bg: 'bg-amber-950/80 text-amber-400 border-amber-800/80',
      icon: AlertCircle,
      label: 'Low Engagement',
    };
  };

  const badge = getLearnerStatusBadge();
  const BadgeIcon = badge.icon;
  const eyeDisplay = EYE_STATE_LABELS[debug.eyeState] || EYE_STATE_LABELS['OPEN'];

  const isVisualMeasurementAvailable =
    isWebcamConnected && (attention.isFaceDetected || debug.faceLostDurationMs <= 3000);

  const getAffectNetSummary = () => {
    if (!isWebcamConnected) return { label: 'Camera Off (Insufficient Data)', tone: 'text-slate-400' };
    if (affectNetStatus === 'INITIALIZING') return { label: 'Loading EfficientNet ONNX...', tone: 'text-amber-400' };
    if (affectNetStatus === 'ERROR') return { label: 'Model Error', tone: 'text-rose-400' };
    if (!isVisualMeasurementAvailable || affectNet?.status === 'NO_FACE') {
      return { label: 'No Face (Insufficient Data)', tone: 'text-slate-400' };
    }
    if (affectNet?.status === 'SUCCESS') {
      return {
        label: `${affectNet.dominantEmotion} (${Math.round(affectNet.confidence * 100)}%) • V:${affectNet.valence.toFixed(2)} A:${affectNet.arousal.toFixed(2)} • ${affectNet.inferenceLatencyMs}ms`,
        tone: 'text-emerald-400',
      };
    }
    return { label: 'Awaiting ONNX frame...', tone: 'text-slate-400' };
  };

  const getCandidateBSummary = () => {
    if (!isWebcamConnected) return { label: 'Camera Off (Insufficient Data)', tone: 'text-slate-400' };
    if (candidateBStatus === 'INITIALIZING') return { label: 'Loading G-Raw ONNX...', tone: 'text-amber-400' };
    if (candidateBStatus === 'ERROR' || candidateB?.status === 'ERROR') return { label: 'Model Error', tone: 'text-rose-400' };
    if (candidateB?.status === 'INSUFFICIENT_DATA') {
      return {
        label: `Buffering (${candidateB.valid_frames}/${candidateB.window_size} frames)`,
        tone: 'text-amber-400',
      };
    }
    if (candidateB?.status === 'SUCCESS' && candidateB.probability !== null) {
      const pct = Math.round(candidateB.probability * 100);
      const threshPct = Math.round(candidateB.threshold * 100);
      const confPct = Math.round(candidateB.confidence * 100);
      return {
        label: `Boredom ${pct}% (≥${threshPct}%) • Conf ${confPct}% • ${candidateB.valid_frames}/${candidateB.window_size}f • ${candidateB.latencyMs}ms`,
        tone: candidateB.is_positive ? 'text-amber-300' : 'text-cyan-300',
      };
    }
    return { label: 'Awaiting 50-frame window...', tone: 'text-slate-400' };
  };

  const getCandidateASummary = () => {
    if (!isWebcamConnected) return { label: 'Camera Off (Insufficient Data)', tone: 'text-slate-400' };
    if (candidateAStatus === 'INITIALIZING') return { label: 'Loading 4-State XGBoost...', tone: 'text-amber-400' };
    if (candidateAStatus === 'ERROR' || candidateA?.status === 'ERROR') return { label: 'Model Error', tone: 'text-rose-400' };
    if (candidateA?.status === 'NO_FACE') return { label: 'No Face (Insufficient Data)', tone: 'text-slate-400' };
    if (candidateA?.status === 'INSUFFICIENT_DATA') {
      return {
        label: `Buffering (${candidateA.buffer_frames}/10 frames, ${candidateA.window_span_sec.toFixed(1)}s)`,
        tone: 'text-amber-400',
      };
    }
    if (candidateA?.status === 'SUCCESS') {
      return {
        label: `4 Independent Scores (Shadow • Uncalibrated) • ${candidateA.latency_ms}ms`,
        tone: 'text-cyan-300',
      };
    }
    return { label: 'Awaiting 13-feature window...', tone: 'text-slate-400' };
  };

  const getCandidateCSummary = () => {
    if (!isWebcamConnected) return { label: 'Camera Off (Insufficient Data)', tone: 'text-slate-400' };
    if (candidateCStatus === 'INITIALIZING') return { label: 'Loading Multimodal Fusion v1...', tone: 'text-amber-400' };
    if (candidateCStatus === 'ERROR' || candidateC?.status === 'ERROR') return { label: 'Model Error', tone: 'text-rose-400' };
    if (candidateC?.status === 'NO_FACE') return { label: 'No Face (Insufficient Data)', tone: 'text-slate-400' };
    if (candidateC?.status === 'INSUFFICIENT_DATA') {
      return {
        label: `Buffering (${candidateC.valid_frames}/${candidateC.window_size} frames)`,
        tone: 'text-amber-400',
      };
    }
    if (candidateC?.status === 'SUCCESS') {
      return {
        label: `4 Independent Scores (EffNet+Temporal) • ${candidateC.latency_ms}ms`,
        tone: 'text-emerald-400',
      };
    }
    return { label: 'Awaiting EffNet+Kinematic window...', tone: 'text-slate-400' };
  };

  const getCandidateESummary = () => {
    if (!isWebcamConnected) return { label: 'Camera Off (Insufficient Data)', tone: 'text-slate-400' };
    if (candidateEStatus === 'INITIALIZING') return { label: 'Loading Ordinal + Uncertainty v1...', tone: 'text-amber-400' };
    if (candidateEStatus === 'ERROR' || candidateE?.status === 'ERROR') return { label: 'Model Error', tone: 'text-rose-400' };
    if (candidateE?.status === 'NO_FACE') return { label: 'No Face (Insufficient Data)', tone: 'text-slate-400' };
    if (candidateE?.status === 'INSUFFICIENT_DATA') {
      return {
        label: `Buffering (${candidateE.valid_frames}/${candidateE.window_size} frames)`,
        tone: 'text-amber-400',
      };
    }
    if (candidateE?.status === 'SUCCESS') {
      const confidentDims = 4 - candidateE.uncertain_count;
      return {
        label: `Ordinal 4-State (${confidentDims}/4 confident) • ${candidateE.latency_ms}ms`,
        tone: confidentDims > 0 ? 'text-emerald-400' : 'text-amber-300',
      };
    }
    return { label: 'Awaiting EffNet+Kinematic window...', tone: 'text-slate-400' };
  };

  const affectNetSummary = getAffectNetSummary();
  const candidateASummary = getCandidateASummary();
  const candidateBSummary = getCandidateBSummary();
  const candidateCSummary = getCandidateCSummary();
  const candidateESummary = getCandidateESummary();

  const handleSimulate = (preset: string) => {
    if (!isDevMode) return;
    setActiveSimulation(preset);
    if (preset === 'RESET') {
      attentionMonitor.setSimulationOverride(null);
      learnerStateClassifier.setRecentQuizScore(85);
      setActiveSimulation(null);
      return;
    }

    if (preset === 'FOCUSED') {
      attentionMonitor.setSimulationOverride({
        attentionScore: 92,
        gazeDirection: 'CENTER',
        status: 'Focused',
        headPose: { yaw: 0, pitch: 0, roll: 0 },
        blinkRateBPM: 16,
        isFaceDetected: true,
      }, {
        eyeState: 'OPEN',
        attentionScore: 92,
        learnerState: 'FOCUSED'
      });
      learnerStateClassifier.setRecentQuizScore(90);
    } else if (preset === 'NORMAL_BLINK') {
      // Test 2: Normal Blink (150ms) -> No Intervention
      attentionMonitor.setSimulationOverride({
        attentionScore: 90,
        gazeDirection: 'CENTER',
        status: 'Focused'
      }, {
        eyeState: 'NORMAL_BLINK',
        closureDurationMs: 150,
        attentionScore: 90
      });
      setTimeout(() => {
        attentionMonitor.setSimulationOverride(null);
        setActiveSimulation(null);
      }, 1500);
    } else if (preset === 'BRIEF_GAZE') {
      // Test 3: Brief Gaze Left 1s -> No Intervention
      attentionMonitor.setSimulationOverride({
        attentionScore: 88,
        gazeDirection: 'LEFT',
        status: 'Focused',
        headPose: { yaw: -14, pitch: 1, roll: 0 },
        isFaceDetected: true,
      });
      setTimeout(() => {
        attentionMonitor.setSimulationOverride(null);
        setActiveSimulation(null);
      }, 1200);
    } else if (preset === 'BRIEF_HEAD') {
      // Test 4: Brief Head Movement 1s -> No Intervention
      attentionMonitor.setSimulationOverride({
        attentionScore: 88,
        gazeDirection: 'CENTER',
        status: 'Focused',
        headPose: { yaw: -22, pitch: 4, roll: 2 },
        isFaceDetected: true,
      });
      setTimeout(() => {
        attentionMonitor.setSimulationOverride(null);
        setActiveSimulation(null);
      }, 1200);
    } else if (preset === 'SINGLE_YAWN') {
      // Test Y1: Single Yawn (2.0s MAR=0.7) -> Focused (90) -> No Intervention
      attentionMonitor.setSimulationOverride({
        attentionScore: 90,
        gazeDirection: 'CENTER',
        status: 'Focused',
        headPose: { yaw: 0, pitch: 0, roll: 0 },
        blinkRateBPM: 18,
        isFaceDetected: true,
      }, {
        eyeState: 'OPEN',
        mar: 0.72,
        mouthState: 'YAWN_DETECTED',
        yawnCount: (debug.yawnCount || 0) + 1,
        recentYawnCount: 1,
        attentionScore: 90,
        learnerState: 'FOCUSED'
      });
      setTimeout(() => {
        attentionMonitor.setSimulationOverride(null);
        setActiveSimulation(null);
      }, 2500);
    } else if (preset === 'FATIGUE_SIGNAL') {
      // Test Y2: Repeated Yawns + Gaze Deviation -> Possible fatigue signal
      attentionMonitor.setSimulationOverride({
        attentionScore: 54,
        gazeDirection: 'LEFT',
        status: 'Looking Away',
        headPose: { yaw: -22, pitch: 6, roll: 0 },
        blinkRateBPM: 28,
        isFaceDetected: true,
      }, {
        eyeState: 'PARTIALLY_CLOSED',
        mar: 0.68,
        mouthState: 'YAWN_DETECTED',
        yawnCount: (debug.yawnCount || 0) + 2,
        recentYawnCount: 2,
        attentionScore: 54,
        learnerState: 'DISTRACTED'
      });
    } else if (preset === 'HIGH_ATTENTION_NEEDS_SUPPORT') {
      // Test 10: High Attention (93) + Academic Needs Support (Quiz: 1/3)
      attentionMonitor.setSimulationOverride({
        attentionScore: 93,
        gazeDirection: 'CENTER',
        status: 'Focused',
        headPose: { yaw: 0, pitch: 0, roll: 0 },
        blinkRateBPM: 18,
        isFaceDetected: true,
      }, {
        eyeState: 'OPEN',
        attentionScore: 93,
        learnerState: 'NEEDS_SUPPORT'
      });
      learnerStateClassifier.setRecentQuizScore(33.3, 'Algorithm Efficiency');
    } else if (preset === 'SUSTAINED_DISENGAGEMENT') {
      // Test 7 & 8: Sustained disengagement (32) -> Micro Quiz eligible
      attentionMonitor.setSimulationOverride({
        attentionScore: 32,
        gazeDirection: 'LEFT',
        status: 'Looking Away',
        headPose: { yaw: -28, pitch: 14, roll: 5 },
        blinkRateBPM: 36,
        isFaceDetected: true,
      }, {
        eyeState: 'PROLONGED_CLOSURE',
        attentionScore: 32,
        learnerState: 'DISTRACTED'
      });
    }
  };

  if (compact) {
    return (
      <div className="rounded-xl bg-[#121413] border border-[#2C312E] p-3 shadow-md space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center space-x-2.5">
            <div className="flex items-center space-x-1.5">
              <span className={`w-2 h-2 rounded-full ${!isWebcamConnected ? 'bg-[#A39B8E]' : attention.attentionScore >= 70 ? 'bg-emerald-400 animate-pulse' : attention.attentionScore >= 50 ? 'bg-[#D9A441]' : 'bg-rose-500'}`} />
              <span className="text-[10px] font-mono text-[#A39B8E] uppercase font-bold">Focus:</span>
              <span className="font-mono font-bold text-xs text-[#E6A65D]">
                {!isWebcamConnected ? 'Off' : isVisualMeasurementAvailable ? `${attention.attentionScore}%` : 'Unavailable'}
              </span>
            </div>

            <div className={`px-2 py-0.5 rounded-full border text-[10px] font-bold flex items-center space-x-1 shadow-sm ${badge.bg}`}>
              <BadgeIcon className="w-2.5 h-2.5" />
              <span>{badge.label}</span>
            </div>

            <span className="text-[10px] font-mono text-[#A39B8E] hidden sm:inline-block">
              Gaze: <strong className="text-[#FAF6EE]">{isVisualMeasurementAvailable ? attention.gazeDirection : '—'}</strong>
            </span>
          </div>

          <div className="flex items-center space-x-2">
            <button
              type="button"
              onClick={() => window.dispatchEvent(new CustomEvent('eduflow:pop_interactive_quiz'))}
              className="px-2.5 py-1 rounded-lg bg-[#E76F45]/15 text-[#E6A65D] border border-[#E76F45]/40 text-[10px] font-bold hover:bg-[#E76F45]/25 transition-all flex items-center space-x-1"
              title="Try interactive knowledge check"
            >
              <span>⚡ Check-In</span>
            </button>

            <button
              type="button"
              onClick={() => setShowDevControls(!showDevControls)}
              className="px-2.5 py-1 rounded-lg bg-[#1C1F1D] text-[#F4EBDD]/85 border border-[#2C312E] hover:text-[#FAF6EE] hover:border-[#E6A65D]/40 transition-all text-[10px] font-mono flex items-center space-x-1"
            >
              <Sliders className="w-2.5 h-2.5 text-[#E6A65D]" />
              <span>Telemetry</span>
              {showDevControls ? <ChevronUp className="w-2.5 h-2.5" /> : <ChevronDown className="w-2.5 h-2.5" />}
            </button>
          </div>
        </div>

        {/* Compact Progress Bar */}
        <div className="w-full bg-[#1C1F1D] h-1.5 rounded-full overflow-hidden border border-[#2C312E]">
          {isVisualMeasurementAvailable ? (
            <div
              className={`h-full rounded-full smooth-metric ${
                attention.attentionScore >= 70
                  ? 'bg-gradient-to-r from-[#253B35] via-[#E6A65D] to-[#E76F45]'
                  : attention.attentionScore >= 50
                  ? 'bg-gradient-to-r from-[#D9A441] to-[#E6A65D]'
                  : 'bg-gradient-to-r from-rose-500 to-[#E76F45]'
              }`}
              style={{ width: `${attention.attentionScore}%` }}
            />
          ) : (
            <div className="h-full w-full bg-[#2C312E]/70 animate-pulse rounded-full" />
          )}
        </div>

        {/* Expandable Diagnostic Drawer */}
        {showDevControls && (
          <div className="pt-2 border-t border-[#182C48] space-y-2.5 animate-fade-in text-[10px] font-mono">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 text-slate-400">
              <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                Eye: <strong className={eyeDisplay.color}>{isVisualMeasurementAvailable ? eyeDisplay.label : '—'}</strong>
              </div>
              <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                Gaze: <strong className="text-slate-200">{isVisualMeasurementAvailable ? attention.gazeDirection : '—'}</strong>
              </div>
              <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                Head: <strong className="text-slate-200">{Math.abs(attention.headPose.yaw) > 18 ? (attention.headPose.yaw < 0 ? 'Left' : 'Right') : Math.abs(attention.headPose.pitch) > 18 ? (attention.headPose.pitch < 0 ? 'Up' : 'Down') : 'Forward'}</strong>
              </div>
              <div className="p-1.5 rounded bg-slate-900 border border-slate-800">
                Face: <strong className={isVisualMeasurementAvailable ? 'text-emerald-400' : 'text-rose-400'}>{isVisualMeasurementAvailable ? 'Detected' : 'Lost'}</strong>
              </div>
            </div>

            <div className="p-2 rounded bg-slate-900/90 border border-slate-800 space-y-1 text-[10px]">
              <div className="flex items-center justify-between text-slate-400">
                <span className="uppercase tracking-wider font-bold text-[#38BDF8]">ML Shadow Inference (Browser-Local)</span>
                <span className="text-[9px] text-emerald-400">Active Telemetry: Rule-Based ({stateInfo.state})</span>
              </div>
              <div className="text-slate-300">
                Candidate A (4-State XGBoost Shadow): <strong className={candidateASummary.tone}>{candidateASummary.label}</strong>
              </div>
              {candidateA?.status === 'SUCCESS' && (
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 pt-0.5">
                  {(['Engagement', 'Boredom', 'Confusion', 'Frustration'] as const).map((target) => {
                    const st = candidateA.states[target];
                    const pct = Math.round((st.expectedScore / 3) * 100);
                    return (
                      <div key={target} className="px-1.5 py-1 rounded bg-slate-950 border border-slate-800 text-[9px]">
                        <span className="text-slate-400 block">{target}</span>
                        <strong className="text-slate-100">{st.label} ({pct}%)</strong>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="text-slate-300">
                EfficientNet-B0 (AffectNet Expression Shadow): <strong className={affectNetSummary.tone}>{affectNetSummary.label}</strong>
              </div>
              <div className="text-slate-300">
                Candidate B (G-Raw Boredom ONNX Shadow): <strong className={candidateBSummary.tone}>{candidateBSummary.label}</strong>
              </div>
              <div className="text-slate-300">
                Candidate C (Multimodal Fusion Shadow): <strong className={candidateCSummary.tone}>{candidateCSummary.label}</strong>
              </div>
              <div className="text-slate-300">
                Candidate E (Ordinal + Uncertainty Shadow): <strong className={candidateESummary.tone}>{candidateESummary.label}</strong>
              </div>
            </div>

            {isSimulated && (
              <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[9px] font-mono font-bold">
                DEV SIMULATION
              </span>
            )}
            {isDevMode && (
              <div className="space-y-1">
                <span className="text-[9px] uppercase tracking-wider text-[#27D7E8] font-bold block">Test Simulation Presets (Dev Only):</span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-1">
                  <button
                    type="button"
                    onClick={() => handleSimulate('FOCUSED')}
                    className="p-1 rounded bg-slate-900 border border-slate-800 hover:border-emerald-500 text-left text-slate-300"
                  >
                    🟢 Focused (92)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSimulate('NORMAL_BLINK')}
                    className="p-1 rounded bg-slate-900 border border-slate-800 hover:border-cyan-500 text-left text-slate-300"
                  >
                    ✨ Normal Blink
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSimulate('SUSTAINED_DISENGAGEMENT')}
                    className="p-1 rounded bg-slate-900 border border-slate-800 hover:border-rose-500 text-left text-slate-300"
                  >
                    🔴 Sustained Low (32)
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSimulate('RESET')}
                    className="p-1 rounded bg-cyan-950 border border-cyan-800 hover:bg-cyan-900 text-cyan-300 text-center"
                  >
                    ↺ Reset
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-2xl p-5 border border-[#2C312E] bg-[#121413] space-y-4">
      {/* Clean Header: Learner State & Status Badge */}
      <div className="flex items-center justify-between">
        <div className="flex items-center space-x-2">
          <Activity className="w-5 h-5 text-[#E6A65D]" />
          <div>
            <span className="text-[10px] font-mono uppercase text-[#A39B8E] block font-bold">LEARNER STATE</span>
            <h3 className="text-sm font-bold text-[#FAF6EE]">{isWebcamConnected ? stateInfo.state : 'STANDBY'}</h3>
          </div>
        </div>

        <div className="flex items-center space-x-2">
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('eduflow:pop_interactive_quiz'))}
            className="px-2.5 py-1 rounded-full bg-[#E76F45]/15 text-[#E6A65D] border border-[#E76F45]/40 text-[10px] font-bold hover:bg-[#E76F45]/25 transition-all flex items-center space-x-1"
            title="Try interactive knowledge challenge"
          >
            <span>⚡ Knowledge Check</span>
          </button>
          <div className={`px-3 py-1 rounded-full border text-xs font-bold flex items-center space-x-1.5 shadow-sm ${badge.bg}`}>
            <BadgeIcon className="w-3.5 h-3.5" />
            <span>{badge.label}</span>
          </div>
        </div>
      </div>

      {/* Attention / Engagement Score Gauge (Stable Height & Layout Containment) */}
      <div className="bg-[#1C1F1D] p-4 rounded-xl border border-[#2C312E] space-y-2 min-h-[96px] flex flex-col justify-between">
        <div className="flex items-center justify-between text-xs">
          <span className="font-bold uppercase tracking-wider text-[#A39B8E]">Attention / Engagement Score</span>
          {!isWebcamConnected ? (
            <span className="text-xs font-semibold text-[#A39B8E] font-mono">
              Camera Off
            </span>
          ) : isVisualMeasurementAvailable ? (
            <span className="font-mono font-extrabold text-lg text-[#E6A65D]">
              {attention.attentionScore} <span className="text-xs text-[#A39B8E] font-normal">/ 100</span>
            </span>
          ) : (
            <span className="text-xs font-semibold text-rose-400 font-mono">
              Temporarily Unavailable
            </span>
          )}
        </div>
        <div className="w-full bg-[#121413] h-2 rounded-full overflow-hidden p-0.5 border border-[#2C312E]">
          {!isWebcamConnected ? (
            <div className="h-full w-full bg-[#2C312E]/50 rounded-full" />
          ) : isVisualMeasurementAvailable ? (
            <div
              className={`h-full rounded-full smooth-metric ${
                attention.attentionScore >= 70
                  ? 'bg-gradient-to-r from-[#253B35] via-[#E6A65D] to-[#E76F45]'
                  : attention.attentionScore >= 50
                  ? 'bg-gradient-to-r from-[#D9A441] to-[#E6A65D]'
                  : 'bg-gradient-to-r from-rose-500 to-[#E76F45]'
              }`}
              style={{ width: `${attention.attentionScore}%` }}
            />
          ) : (
            <div className="h-full w-full bg-[#2C312E]/70 animate-pulse rounded-full" />
          )}
        </div>
        <div className="min-h-[16px] flex items-center">
          {!isWebcamConnected ? (
            <p className="text-[10px] text-[#A39B8E] italic">
              Webcam is off. Enable camera access to measure local attention &amp; gaze (0 video frames leave your device).
            </p>
          ) : !isVisualMeasurementAvailable && (
            <p className="text-[10px] text-slate-400 italic">
              Visual engagement temporarily unavailable. Please position your face toward the camera.
            </p>
          )}
        </div>
      </div>

      {/* Simple 4-Card Telemetry Grid (Student-Facing) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        {/* Eye */}
        <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800/80 space-y-0.5">
          <span className="text-[10px] font-mono text-slate-400 uppercase font-semibold flex items-center space-x-1">
            <Eye className="w-3 h-3 text-indigo-400" />
            <span>Eye</span>
          </span>
          <div className={`text-xs font-bold font-mono ${eyeDisplay.color}`}>
            {isVisualMeasurementAvailable ? eyeDisplay.label : '—'}
          </div>
        </div>

        {/* Gaze */}
        <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800/80 space-y-0.5">
          <span className="text-[10px] font-mono text-slate-400 uppercase font-semibold flex items-center space-x-1">
            <Compass className="w-3 h-3 text-cyan-400" />
            <span>Gaze</span>
          </span>
          <div className="text-xs font-bold font-mono text-slate-200">
            {isVisualMeasurementAvailable ? attention.gazeDirection : '—'}
          </div>
        </div>

        {/* Head */}
        <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800/80 space-y-0.5">
          <span className="text-[10px] font-mono text-slate-400 uppercase font-semibold flex items-center space-x-1">
            <User className="w-3 h-3 text-emerald-400" />
            <span>Head</span>
          </span>
          <div className="text-xs font-bold font-mono text-slate-200">
            {isVisualMeasurementAvailable
              ? (Math.abs(attention.headPose.yaw) > 18
                  ? (attention.headPose.yaw < 0 ? 'Left' : 'Right')
                  : Math.abs(attention.headPose.pitch) > 18
                  ? (attention.headPose.pitch < 0 ? 'Up' : 'Down')
                  : 'Forward')
              : '—'}
          </div>
        </div>

        {/* Face */}
        <div className="bg-slate-900/60 rounded-xl p-3 border border-slate-800/80 space-y-0.5">
          <span className="text-[10px] font-mono text-slate-400 uppercase font-semibold flex items-center space-x-1">
            <Check className="w-3 h-3 text-cyan-400" />
            <span>Face</span>
          </span>
          <div className={`text-xs font-bold font-mono ${!isWebcamConnected ? 'text-slate-400' : isVisualMeasurementAvailable ? 'text-emerald-400' : 'text-rose-400'}`}>
            {!isWebcamConnected ? 'Camera Off' : isVisualMeasurementAvailable ? 'Detected' : 'Not Detected'}
          </div>
        </div>
      </div>

      {/* ML Shadow Inference (ONNX) Status Panel */}
      <div className="bg-[#12151B] p-3.5 rounded-xl border border-[#232936] space-y-1.5 text-[11px] font-mono">
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-wider font-bold text-[#38BDF8]">
            ML Shadow Inference (Browser-Local)
          </span>
          <span className="text-[10px] text-emerald-400">Active Telemetry: Rule-Based ({stateInfo.state})</span>
        </div>
        <div className="text-slate-300">
          Candidate A (4-State XGBoost Shadow): <strong className={candidateASummary.tone}>{candidateASummary.label}</strong>
        </div>
        {candidateA?.status === 'SUCCESS' && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 py-1">
            {(['Engagement', 'Boredom', 'Confusion', 'Frustration'] as const).map((target) => {
              const st = candidateA.states[target];
              const pct = Math.round((st.expectedScore / 3) * 100);
              return (
                <div key={target} className="p-1.5 rounded bg-slate-950 border border-slate-800 text-[10px]">
                  <span className="text-slate-400 block">{target}</span>
                  <strong className="text-slate-100">{st.label} ({pct}%)</strong>
                </div>
              );
            })}
          </div>
        )}
        <div className="text-slate-300">
          EfficientNet-B0 (AffectNet Expression Shadow): <strong className={affectNetSummary.tone}>{affectNetSummary.label}</strong>
        </div>
        <div className="text-slate-300">
          Candidate B (G-Raw Boredom ONNX Shadow): <strong className={candidateBSummary.tone}>{candidateBSummary.label}</strong>
        </div>
        <div className="text-slate-300">
          Candidate C (Multimodal Fusion Shadow): <strong className={candidateCSummary.tone}>{candidateCSummary.label}</strong>
        </div>
        <div className="text-slate-300">
          Candidate E (Ordinal + Uncertainty Shadow): <strong className={candidateESummary.tone}>{candidateESummary.label}</strong>
        </div>
        <p className="text-[10px] text-slate-500 font-sans">
          Shadow-only ML: Candidate A reports four independent, uncalibrated XGBoost scores without asserting a dominant state; Candidate B and EfficientNet-B0 run in parallel shadow mode. Adaptive check-ins remain governed solely by rule-based signals and cooldown safeguards.
        </p>
      </div>

      {/* Historical Intervention Context (Shown only if prior intervention occurred) */}
      {lastIntervention && (
        <div className="p-3 bg-slate-950/80 rounded-xl border border-slate-800/80 text-[11px] space-y-1">
          <div className="flex items-center justify-between font-mono text-[10px]">
            <span className="text-amber-400 font-bold uppercase flex items-center space-x-1">
              <Clock className="w-3 h-3" />
              <span>Prior Support: {lastIntervention.type}</span>
            </span>
            <span className="text-slate-400">{lastIntervention.resolved ? '✓ Completed' : 'In Progress'}</span>
          </div>
          <p className="text-slate-300">
            Context: <span className="text-slate-100">{lastIntervention.triggerReason}</span> • 
            Attention at trigger: <span className="text-cyan-400 font-mono font-bold">{lastIntervention.triggerScore}/100</span>
          </p>
        </div>
      )}

      {/* Developer & Evaluator Diagnostic Controls (Dev mode only) */}
      <div className="pt-2 border-t border-slate-800">
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span>Perception Rate: <strong className="text-cyan-400 font-mono">{attention.fps} FPS</strong></span>
          {isDevMode && (
            <button
              onClick={() => setShowDevControls(!showDevControls)}
              className="flex items-center space-x-1 text-slate-400 hover:text-slate-200 transition-colors font-mono"
            >
              <Sliders className="w-3 h-3 text-cyan-400" />
              <span className="text-[10px]">Developer Test Controls</span>
              {showDevControls ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </button>
          )}
        </div>

        {isDevMode && showDevControls && (
          <div className="mt-3 p-3 bg-slate-950/90 rounded-xl border border-slate-800/80 space-y-3 animate-fade-in text-[11px]">
            <div>
              <span className="text-[10px] font-mono text-cyan-400 font-bold uppercase block mb-1.5">
                Research Test Scenarios (Multimodal & Yawn Pipeline)
              </span>
              <div className="grid grid-cols-2 gap-1.5 font-mono">
                <button
                  type="button"
                  onClick={() => handleSimulate('FOCUSED')}
                  className={`py-1 px-2 rounded border text-[10px] transition-all text-left ${
                    activeSimulation === 'FOCUSED' ? 'bg-emerald-600 text-white border-emerald-400' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  🟢 Test 1: Focused (92)
                </button>
                <button
                  type="button"
                  onClick={() => handleSimulate('NORMAL_BLINK')}
                  className="py-1 px-2 rounded border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 text-[10px] text-left"
                >
                  ✨ Test 2: Normal Blink (150ms)
                </button>
                <button
                  type="button"
                  onClick={() => handleSimulate('SINGLE_YAWN')}
                  className={`py-1 px-2 rounded border text-[10px] transition-all text-left ${
                    activeSimulation === 'SINGLE_YAWN' ? 'bg-amber-600 text-white border-amber-400' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  🥱 Test Y1: Single Yawn (No Quiz)
                </button>
                <button
                  type="button"
                  onClick={() => handleSimulate('FATIGUE_SIGNAL')}
                  className={`py-1 px-2 rounded border text-[10px] transition-all text-left ${
                    activeSimulation === 'FATIGUE_SIGNAL' ? 'bg-rose-600 text-white border-rose-400' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  😴 Test Y2: 2 Yawns + Gaze Away
                </button>
                <button
                  type="button"
                  onClick={() => handleSimulate('BRIEF_GAZE')}
                  className="py-1 px-2 rounded border border-slate-800 bg-slate-900 text-slate-300 hover:bg-slate-800 text-[10px] text-left"
                >
                  👀 Test 3: Brief Gaze Left (1s)
                </button>
                <button
                  type="button"
                  onClick={() => handleSimulate('HIGH_ATTENTION_NEEDS_SUPPORT')}
                  className={`py-1 px-2 rounded border text-[10px] transition-all text-left ${
                    activeSimulation === 'HIGH_ATTENTION_NEEDS_SUPPORT' ? 'bg-indigo-600 text-white border-indigo-400' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  🔵 Test 10: Focused (93) + Quiz Difficulty
                </button>
                <button
                  type="button"
                  onClick={() => handleSimulate('SUSTAINED_DISENGAGEMENT')}
                  className={`py-1 px-2 rounded border text-[10px] transition-all text-left ${
                    activeSimulation === 'SUSTAINED_DISENGAGEMENT' ? 'bg-rose-600 text-white border-rose-400' : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  🔴 Test 7/8: Sustained Low (32)
                </button>
                <button
                  type="button"
                  onClick={() => handleSimulate('RESET')}
                  className="py-1 px-2 rounded border border-cyan-800/60 bg-cyan-950 text-cyan-300 hover:bg-cyan-900 text-[10px] col-span-2 flex items-center justify-center space-x-1"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Reset to Live Webcam</span>
                </button>
              </div>
            </div>

            {/* Diagnostic Feature Panel for Evaluators & Debugging */}
            <div className="pt-2 border-t border-slate-800/60 grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-1.5 text-[10px] font-mono text-slate-400">
              <div>Face: <span className={attention.isFaceDetected ? 'text-emerald-400 font-bold' : 'text-rose-400'}>{attention.isFaceDetected ? 'Detected' : 'Not Detected'}</span></div>
              <div>Eye openness: <span className="text-slate-200 font-bold">{debug.eyeOpenness?.toFixed(2) || (debug.avgEAR / (debug.baselineEAR || 0.28)).toFixed(2)}</span></div>
              <div>Blink: <span className={debug.blinkStatus === 'NORMAL' ? 'text-cyan-400 font-bold' : debug.blinkStatus === 'PROLONGED' ? 'text-rose-400 font-bold' : 'text-slate-300'}>{debug.blinkStatus || 'NONE'}</span></div>
              
              <div>Gaze: <span className="text-cyan-300 font-bold">{attention.gazeDirection}</span></div>
              <div>Head: <span className="text-emerald-300 font-bold">{Math.abs(attention.headPose.yaw) > 18 ? (attention.headPose.yaw < 0 ? 'LEFT' : 'RIGHT') : Math.abs(attention.headPose.pitch) > 18 ? (attention.headPose.pitch < 0 ? 'UP' : 'DOWN') : 'FORWARD'}</span></div>
              <div>Mouth MAR: <span className="text-amber-300 font-bold">{debug.mar.toFixed(2)}</span></div>
              
              <div>Mouth duration: <span className="text-slate-300">{debug.mouthOpenDurationMs || 0} ms</span></div>
              <div>Yawn: <span className={debug.yawnState === 'CONFIRMED' ? 'text-amber-400 font-bold' : debug.yawnState === 'CANDIDATE' ? 'text-cyan-400 font-bold' : 'text-slate-400'}>{debug.yawnState || (debug.yawnCount > 0 ? 'CONFIRMED' : 'NO')}</span></div>
              <div>Interaction: <span className={debug.interactionStatus === 'ACTIVE' ? 'text-emerald-400 font-bold' : 'text-amber-400'}>{debug.interactionStatus || 'ACTIVE'}</span></div>
              
              <div>Inactivity: <span className="text-slate-300">{debug.inactivitySeconds || 0} s</span></div>
              <div>Smoothed engagement: <span className="text-cyan-400 font-bold">{attention.attentionScore}</span></div>
              <div>Possible off-task: <span className={context.offTaskLikelihood === 'HIGH' ? 'text-rose-400 font-bold' : context.offTaskLikelihood === 'MEDIUM' ? 'text-amber-400 font-bold' : 'text-emerald-400'}>{context.offTaskLikelihood}</span></div>
              
              <div>Academic state: <span className={context.knowledgeState === 'NEEDS_SUPPORT' ? 'text-indigo-400 font-bold' : 'text-emerald-400'}>{context.knowledgeState}</span></div>
              <div>Learner state: <span className="text-cyan-300 font-bold">{stateInfo.state}</span></div>
              <div>Intervention: <span className={closedLoopController.getActiveInterventionId() ? 'text-amber-300 font-bold' : 'text-slate-400'}>{closedLoopController.getActiveInterventionId() ? (lastIntervention?.type || 'ACTIVE') : 'NONE'}</span></div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
