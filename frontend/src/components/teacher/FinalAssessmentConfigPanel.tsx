import React, { useState, useEffect } from 'react';
import { Award, Plus, Trash2, Save, AlertCircle, CheckCircle2, HelpCircle } from 'lucide-react';
import { courseApi } from '../../services/api';
import type { FinalAssessmentQuestionIn, FinalAssessmentTeacherView } from '../../types';

interface FinalAssessmentConfigPanelProps {
  courseId: number;
  courseTitle: string;
  onSaved?: () => void;
}

const emptyQuestion = (): FinalAssessmentQuestionIn => ({
  question_text: '',
  options: ['', '', '', ''],
  correct_option_index: 0,
  explanation: '',
  difficulty_level: 'Medium',
});

export const FinalAssessmentConfigPanel: React.FC<FinalAssessmentConfigPanelProps> = ({
  courseId,
  courseTitle,
  onSaved,
}) => {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const [title, setTitle] = useState(`Final Assessment: ${courseTitle}`);
  const [passingScore, setPassingScore] = useState<number>(70);
  const [retakePolicy, setRetakePolicy] = useState<'unlimited' | 'limited'>('unlimited');
  const [maxRetakes, setMaxRetakes] = useState<number>(3);
  const [timeLimitMinutes, setTimeLimitMinutes] = useState<string>('');
  const [proctoringRequired, setProctoringRequired] = useState<boolean>(false);
  const [questions, setQuestions] = useState<FinalAssessmentQuestionIn[]>([emptyQuestion()]);
  const [isConfigured, setIsConfigured] = useState(false);

  useEffect(() => {
    let mounted = true;
    const loadExisting = async () => {
      setLoading(true);
      setErrorMsg(null);
      try {
        const res = (await courseApi.getFinalAssessment(courseId)) as FinalAssessmentTeacherView;
        if (!mounted) return;
        setIsConfigured(true);
        setTitle(res.title || `Final Assessment: ${courseTitle}`);
        setPassingScore(res.passing_score_percentage ?? 70);
        if (res.max_retakes === null || res.max_retakes === undefined) {
          setRetakePolicy('unlimited');
        } else {
          setRetakePolicy('limited');
          setMaxRetakes(res.max_retakes);
        }
        setTimeLimitMinutes(res.time_limit_minutes ? String(res.time_limit_minutes) : '');
        setProctoringRequired(Boolean(res.proctoring_required));
        if (Array.isArray(res.questions) && res.questions.length > 0) {
          setQuestions(
            res.questions.map((q) => ({
              question_text: q.question_text,
              options: q.options && q.options.length >= 2 ? q.options : ['', '', '', ''],
              correct_option_index: q.correct_option_index ?? 0,
              explanation: q.explanation || '',
              difficulty_level: q.difficulty_level || 'Medium',
            }))
          );
        }
      } catch (err: any) {
        if (!mounted) return;
        if (err?.response?.status === 404) {
          setIsConfigured(false);
        } else {
          setErrorMsg(err?.response?.data?.detail || 'Unable to load final assessment configuration.');
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };
    loadExisting();
    return () => {
      mounted = false;
    };
  }, [courseId, courseTitle]);

  const updateQuestion = (idx: number, patch: Partial<FinalAssessmentQuestionIn>) => {
    setQuestions((prev) => prev.map((q, i) => (i === idx ? { ...q, ...patch } : q)));
  };

  const updateOption = (qIdx: number, optIdx: number, value: string) => {
    setQuestions((prev) =>
      prev.map((q, i) => {
        if (i !== qIdx) return q;
        const nextOpts = [...q.options];
        nextOpts[optIdx] = value;
        return { ...q, options: nextOpts };
      })
    );
  };

  const handleSave = async () => {
    setErrorMsg(null);
    setSuccessMsg(null);

    if (!title.trim()) {
      setErrorMsg('Assessment title is required.');
      return;
    }
    if (passingScore < 1 || passingScore > 100 || Number.isNaN(passingScore)) {
      setErrorMsg('Passing score must be between 1% and 100%.');
      return;
    }
    if (retakePolicy === 'limited' && (!Number.isInteger(maxRetakes) || maxRetakes < 1)) {
      setErrorMsg('Maximum attempts must be at least 1 when retake limit is enabled.');
      return;
    }
    if (questions.length < 1) {
      setErrorMsg('Add at least 1 question to configure the mandatory final assessment.');
      return;
    }

    for (let i = 0; i < questions.length; i++) {
      const q = questions[i];
      if (!q.question_text.trim()) {
        setErrorMsg(`Question ${i + 1} text cannot be empty.`);
        return;
      }
      if (q.options.some((o) => !o.trim())) {
        setErrorMsg(`All answer options in Question ${i + 1} must be filled in.`);
        return;
      }
      if (q.correct_option_index < 0 || q.correct_option_index >= q.options.length) {
        setErrorMsg(`Select a valid correct option for Question ${i + 1}.`);
        return;
      }
    }

    setSaving(true);
    try {
      const parsedLimit = timeLimitMinutes.trim() ? Number(timeLimitMinutes) : null;
      await courseApi.configureFinalAssessment(courseId, {
        title: title.trim(),
        passing_score_percentage: Number(passingScore),
        max_retakes: retakePolicy === 'unlimited' ? null : Number(maxRetakes),
        time_limit_minutes: parsedLimit && parsedLimit > 0 ? parsedLimit : null,
        proctoring_required: proctoringRequired,
        questions: questions.map((q) => ({
          question_text: q.question_text.trim(),
          options: q.options.map((o) => o.trim()),
          correct_option_index: q.correct_option_index,
          explanation: q.explanation?.trim() || 'Course comprehensive knowledge question',
          difficulty_level: q.difficulty_level || 'Medium',
        })),
      });
      setIsConfigured(true);
      setSuccessMsg('Final assessment configuration saved to database.');
      onSaved?.();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.detail || 'Failed to save final assessment configuration.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <div className="py-10 text-center text-xs text-[#9FB2C5] font-mono">Loading final assessment configuration...</div>;
  }

  return (
    <div className="space-y-5">
      <div className="p-4 rounded-xl bg-[#0D1E32] border border-[#24425C] flex items-center justify-between">
        <div className="flex items-center space-x-3">
          <Award className="w-5 h-5 text-[#27D7E8]" />
          <div>
            <h3 className="text-sm font-bold text-white">Mandatory Final Course Assessment</h3>
            <p className="text-[11px] text-[#9FB2C5]">
              {isConfigured
                ? 'Configured. Students must pass this assessment to complete the course and claim a certificate.'
                : 'Not yet configured. Courses cannot be completed or certified until a final assessment is configured.'}
            </p>
          </div>
        </div>
        <span
          className={`px-2.5 py-1 rounded-lg text-[10px] font-bold font-mono uppercase ${
            isConfigured ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-700' : 'bg-amber-950/60 text-amber-300 border border-amber-700'
          }`}
        >
          {isConfigured ? 'Active' : 'Required'}
        </span>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-300 text-xs font-semibold flex items-center space-x-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {successMsg && (
        <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-800 text-emerald-300 text-xs font-semibold flex items-center space-x-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* Policy Settings */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 rounded-xl bg-[#102033] border border-[#24425C]">
        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-[#9FB2C5] mb-1 uppercase">Assessment Title *</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#24425C] text-white text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#9FB2C5] mb-1 uppercase">Passing Score (%) *</label>
          <input
            type="number"
            min={1}
            max={100}
            step={1}
            value={passingScore}
            onChange={(e) => setPassingScore(Number(e.target.value))}
            className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#24425C] text-white text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#9FB2C5] mb-1 uppercase">Time Limit (Minutes, optional)</label>
          <input
            type="number"
            min={1}
            placeholder="No time limit"
            value={timeLimitMinutes}
            onChange={(e) => setTimeLimitMinutes(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#24425C] text-white text-sm"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-[#9FB2C5] mb-1 uppercase">Retake Policy *</label>
          <select
            value={retakePolicy}
            onChange={(e) => setRetakePolicy(e.target.value as 'unlimited' | 'limited')}
            className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#24425C] text-white text-sm"
          >
            <option value="unlimited">Unlimited Retakes</option>
            <option value="limited">Limited Attempts</option>
          </select>
        </div>

        {retakePolicy === 'limited' && (
          <div>
            <label className="block text-xs font-bold text-[#9FB2C5] mb-1 uppercase">Max Total Attempts *</label>
            <input
              type="number"
              min={1}
              step={1}
              value={maxRetakes}
              onChange={(e) => setMaxRetakes(Number(e.target.value))}
              className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#24425C] text-white text-sm"
            />
          </div>
        )}

        <div className="md:col-span-2 pt-2 border-t border-[#24425C]/60">
          <label className="flex items-start space-x-2.5 cursor-pointer text-xs text-[#E2E8F0]">
            <input
              type="checkbox"
              checked={proctoringRequired}
              onChange={(e) => setProctoringRequired(e.target.checked)}
              className="mt-0.5"
            />
            <div>
              <span className="font-bold">Require Privacy-First Webcam Proctoring</span>
              <p className="text-[11px] text-[#9FB2C5] mt-0.5">
                When enabled, students must grant camera consent and verify face presence before starting. Raw frames
                are never uploaded; only event metadata is logged for review.
              </p>
            </div>
          </label>
        </div>
      </div>

      {/* Questions Editor */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-bold uppercase tracking-wider text-[#27D7E8]">
            Assessment Questions ({questions.length})
          </h4>
          <button
            type="button"
            onClick={() => setQuestions((prev) => [...prev, emptyQuestion()])}
            className="px-3 py-1.5 rounded-lg bg-[#162B44] hover:bg-[#1E3A5C] text-[#58E6F2] text-xs font-bold flex items-center space-x-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Question</span>
          </button>
        </div>

        {questions.map((q, qIdx) => (
          <div key={qIdx} className="p-4 rounded-xl bg-[#0D1E32] border border-[#24425C] space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-white flex items-center space-x-1.5">
                <HelpCircle className="w-3.5 h-3.5 text-[#27D7E8]" />
                <span>Question {qIdx + 1}</span>
              </span>
              {questions.length > 1 && (
                <button
                  type="button"
                  onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== qIdx))}
                  className="text-rose-400 hover:text-rose-300 text-xs flex items-center space-x-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove</span>
                </button>
              )}
            </div>

            <textarea
              rows={2}
              placeholder="Enter assessment question..."
              value={q.question_text}
              onChange={(e) => updateQuestion(qIdx, { question_text: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-[#081322] border border-[#24425C] text-white text-xs"
            />

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {q.options.map((opt, oIdx) => (
                <div key={oIdx} className="flex items-center space-x-2">
                  <input
                    type="radio"
                    name={`correct_${qIdx}`}
                    checked={q.correct_option_index === oIdx}
                    onChange={() => updateQuestion(qIdx, { correct_option_index: oIdx })}
                    title="Mark as correct answer"
                  />
                  <input
                    type="text"
                    placeholder={`Option ${oIdx + 1}`}
                    value={opt}
                    onChange={(e) => updateOption(qIdx, oIdx, e.target.value)}
                    className="flex-1 px-2.5 py-1.5 rounded-lg bg-[#081322] border border-[#24425C] text-white text-xs"
                  />
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="text"
                placeholder="Explanation (shown after grading)"
                value={q.explanation || ''}
                onChange={(e) => updateQuestion(qIdx, { explanation: e.target.value })}
                className="md:col-span-2 px-2.5 py-1.5 rounded-lg bg-[#081322] border border-[#24425C] text-white text-xs"
              />
              <select
                value={q.difficulty_level || 'Medium'}
                onChange={(e) => updateQuestion(qIdx, { difficulty_level: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg bg-[#081322] border border-[#24425C] text-white text-xs"
              >
                <option value="Easy">Easy</option>
                <option value="Medium">Medium</option>
                <option value="Hard">Hard</option>
              </select>
            </div>
          </div>
        ))}
      </div>

      <div className="flex justify-end gap-3">
        {isConfigured && (
          <button
            type="button"
            disabled={saving}
            onClick={async () => {
              if (!window.confirm('Delete this final assessment? This is only allowed before any student submits an attempt.')) return;
              setSaving(true);
              setErrorMsg(null);
              setSuccessMsg(null);
              try {
                await courseApi.deleteFinalAssessment(courseId);
                setIsConfigured(false);
                setQuestions([emptyQuestion()]);
                setSuccessMsg('Final assessment deleted.');
                onSaved?.();
              } catch (err: any) {
                setErrorMsg(err?.response?.data?.detail || 'Failed to delete final assessment.');
              } finally {
                setSaving(false);
              }
            }}
            className="px-4 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-400 hover:bg-rose-500/25 font-bold text-xs flex items-center space-x-1.5 disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
            <span>Delete Assessment</span>
          </button>
        )}
        <button
          type="button"
          onClick={handleSave}
          disabled={saving}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#27D7E8] to-[#0EA5E9] text-[#07111F] font-bold text-xs flex items-center space-x-2 disabled:opacity-50"
        >
          <Save className="w-4 h-4" />
          <span>{saving ? 'Saving Assessment...' : 'Save Final Assessment'}</span>
        </button>
      </div>
    </div>
  );
};
