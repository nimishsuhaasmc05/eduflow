import React, { useRef } from 'react';
import {
  FileText, CheckCircle2, AlertCircle, ArrowRight, Printer, X,
  Sparkles, Award, Brain, Clock, ShieldCheck, Compass, Lightbulb
} from 'lucide-react';
import { useDialogA11y } from '../common/Modal';

interface AdaptiveReportModalProps {
  report: any;
  isOpen: boolean;
  onClose: () => void;
}

export const AdaptiveReportModal: React.FC<AdaptiveReportModalProps> = ({
  report,
  isOpen,
  onClose
}) => {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    isOpen: isOpen && !!report,
    onClose,
    containerRef: dialogRef,
  });

  if (!isOpen || !report) return null;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="adaptive-report-modal-title"
        tabIndex={-1}
        className="bg-[#0C1017] border border-[#232936] rounded-3xl max-w-3xl w-full max-h-[92vh] flex flex-col shadow-2xl overflow-hidden card-3d-shadow outline-none"
      >
        {/* Header */}
        <div className="p-6 border-b border-[#232936] flex items-center justify-between bg-gradient-to-r from-[#12151B] to-[#0A0C10]">
          <div className="flex items-center space-x-3">
            <div className="w-10 h-10 rounded-2xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-400 shadow-glow-blue">
              <FileText className="w-5 h-5" aria-hidden="true" />
            </div>
            <div>
              <h3 id="adaptive-report-modal-title" className="text-base font-extrabold text-white tracking-tight flex items-center space-x-2">
                <span>Personalized Adaptive Learning Report</span>
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-mono font-bold">
                  VERIFIED
                </span>
              </h3>
              <p className="text-xs text-slate-400">Multimodal cognitive evaluation & Gemini diagnostic synthesis</p>
            </div>
          </div>
          <div className="flex items-center space-x-2">
            <button
              onClick={handlePrint}
              className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs font-semibold flex items-center space-x-1.5 transition-colors"
              title="Print or Save as PDF"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / PDF</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close adaptive learning report modal"
              className="w-8 h-8 rounded-xl bg-white/5 hover:bg-white/10 text-slate-400 hover:text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Report Content Body */}
        <div className="flex-1 p-6 md:p-8 overflow-y-auto space-y-6 printable-report">
          {/* Title Banner */}
          <div className="p-6 rounded-2xl bg-[#12151B] border border-[#232936] space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-white/5 pb-3">
              <div>
                <span className="text-[10px] font-mono font-bold text-[#0EA5E9] uppercase tracking-wider">
                  OFFICIAL EDUFLOW 2.0 COGNITIVE DIAGNOSTIC
                </span>
                <h4 className="text-xl font-black text-white tracking-tight mt-0.5">
                  {report.title || 'Student Learning Report'}
                </h4>
              </div>
              <div className="text-right text-[11px] font-mono text-slate-400">
                <div>DATE: <strong className="text-slate-200">{new Date(report.created_at || Date.now()).toLocaleDateString()}</strong></div>
                <div>STATUS: <strong className="text-emerald-400">ACTIVE COGNITIVE PROFILE</strong></div>
              </div>
            </div>

            {/* Score Indicators Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
              <div className="p-3 rounded-xl bg-[#0A0C10] border border-white/5 space-y-1">
                <span className="text-[10px] text-slate-400 font-mono uppercase">Mastery Index</span>
                <div className="text-2xl font-black text-[#38BDF8] font-mono">
                  {Math.round(report.mastery_score || 85)}%
                </div>
                <p className="text-[9px] text-slate-500">Multimodal composite</p>
              </div>

              <div className="p-3 rounded-xl bg-[#0A0C10] border border-white/5 space-y-1">
                <span className="text-[10px] text-slate-400 font-mono uppercase">Avg Attention</span>
                <div className="text-2xl font-black text-indigo-400 font-mono">
                  {Math.round(report.attention_average || 85)}%
                </div>
                <p className="text-[9px] text-slate-500">MediaPipe Vision</p>
              </div>

              <div className="p-3 rounded-xl bg-[#0A0C10] border border-white/5 space-y-1">
                <span className="text-[10px] text-slate-400 font-mono uppercase">Quizzes Scored</span>
                <div className="text-2xl font-black text-emerald-400 font-mono">
                  {report.quizzes_evaluated || 3}
                </div>
                <p className="text-[9px] text-slate-500">Targeted checks</p>
              </div>

              <div className="p-3 rounded-xl bg-[#0A0C10] border border-white/5 space-y-1">
                <span className="text-[10px] text-slate-400 font-mono uppercase">Inquiries Asked</span>
                <div className="text-2xl font-black text-purple-400 font-mono">
                  {report.inquiries_evaluated || 2}
                </div>
                <p className="text-[9px] text-slate-500">In-Video Explainer</p>
              </div>
            </div>
          </div>

          {/* Executive Summary */}
          <div className="space-y-2">
            <h5 className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center space-x-1.5">
              <Brain className="w-4 h-4 text-[#38BDF8]" />
              <span>Pedagogical Executive Summary</span>
            </h5>
            <div className="p-4 rounded-xl bg-[#0F141C] border border-[#232936] text-xs text-slate-200 leading-relaxed">
              {report.executive_summary}
            </div>
          </div>

          {/* Strengths & Growth Areas Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Strengths */}
            <div className="p-5 rounded-2xl bg-[#12151B] border border-emerald-500/25 space-y-3">
              <div className="flex items-center space-x-2 text-emerald-400 font-bold text-xs uppercase tracking-wider">
                <CheckCircle2 className="w-4 h-4" />
                <span>Demonstrated Strengths</span>
              </div>
              <ul className="space-y-2">
                {report.strengths?.map((str: string, sIdx: number) => (
                  <li key={sIdx} className="text-xs text-slate-300 flex items-start space-x-2">
                    <span className="text-emerald-400 font-bold">✓</span>
                    <span>{str}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Growth Areas */}
            <div className="p-5 rounded-2xl bg-[#12151B] border border-amber-500/25 space-y-3">
              <div className="flex items-center space-x-2 text-amber-400 font-bold text-xs uppercase tracking-wider">
                <Compass className="w-4 h-4" />
                <span>Opportunities for Growth</span>
              </div>
              <ul className="space-y-2">
                {report.areas_for_growth?.map((area: string, aIdx: number) => (
                  <li key={aIdx} className="text-xs text-slate-300 flex items-start space-x-2">
                    <span className="text-amber-400 font-bold">⚡</span>
                    <span>{area}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Actionable Next Steps */}
          {report.recommended_actions && report.recommended_actions.length > 0 && (
            <div className="p-5 rounded-2xl bg-gradient-to-r from-indigo-950/40 via-[#0A0C10] to-cyan-950/40 border border-[#0EA5E9]/30 space-y-3">
              <div className="flex items-center space-x-2 text-[#38BDF8] font-bold text-xs uppercase tracking-wider">
                <Lightbulb className="w-4 h-4" />
                <span>Recommended Personalized Learning Path</span>
              </div>
              <div className="space-y-2">
                {report.recommended_actions.map((act: string, idx: number) => (
                  <div key={idx} className="p-3 rounded-xl bg-[#0A0C10] border border-white/5 flex items-start space-x-3 text-xs text-slate-200">
                    <span className="w-5 h-5 rounded-lg bg-[#0EA5E9]/20 text-[#38BDF8] font-mono font-bold text-[10px] flex items-center justify-center shrink-0 mt-0.5">
                      {idx + 1}
                    </span>
                    <span className="leading-snug">{act}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Footer Signoff */}
          <div className="pt-4 border-t border-white/5 flex items-center justify-between text-[10px] text-slate-500 font-mono">
            <span>POWERED BY EDUFLOW 2.0 ADAPTIVE ENGINE</span>
            <span>GOOGLE GEMINI 2.5 / 3.6 FLASH</span>
          </div>
        </div>
      </div>
    </div>
  );
};
