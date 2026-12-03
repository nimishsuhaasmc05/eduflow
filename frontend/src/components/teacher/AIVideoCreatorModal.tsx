import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { aiVideoApi } from '../../services/api';
import { useDialogA11y } from '../common/Modal';
import { Course } from '../../types';
import {
  Sparkles, Video, Play, Pause, CheckCircle2, ChevronRight,
  Code, BookOpen, Layers, Clock, HelpCircle, X, ArrowRight,
  RefreshCw, Check, AlertCircle, Compass, FileText, Edit3,
  ThumbsUp, ThumbsDown, Send, Eye, ShieldCheck
} from 'lucide-react';

interface AIVideoCreatorModalProps {
  courses: Course[];
  isOpen: boolean;
  initialVideoId?: number | null;
  onClose: () => void;
  onCreated?: () => void;
}

export const AIVideoCreatorModal: React.FC<AIVideoCreatorModalProps> = ({
  courses,
  isOpen,
  initialVideoId,
  onClose,
  onCreated
}) => {
  const dialogRef = React.useRef<HTMLDivElement | null>(null);

  useDialogA11y({
    isOpen,
    onClose,
    containerRef: dialogRef,
  });

  // 1. Generation Parameters
  const [topic, setTopic] = useState('');
  const [description, setDescription] = useState('');
  const [learningObjectivesText, setLearningObjectivesText] = useState('');
  const [difficulty, setDifficulty] = useState('Intermediate');
  const [durationSeconds, setDurationSeconds] = useState(60);
  const [selectedCourseId, setSelectedCourseId] = useState<number>(courses[0]?.id || 0);

  // 2. Job States
  const [generating, setGenerating] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [regeneratingSceneNum, setRegeneratingSceneNum] = useState<number | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // 3. Active Studio Data
  const [activeVideoId, setActiveVideoId] = useState<number | null>(null);
  const [videoData, setVideoData] = useState<any | null>(null);
  const [activeTab, setActiveTab] = useState<'preview' | 'script' | 'storyboard' | 'quiz'>('preview');
  const [activeSceneIndex, setActiveSceneIndex] = useState(0);

  // Editable fields for review
  const [editableScript, setEditableScript] = useState('');
  const [editableScenes, setEditableScenes] = useState<any[]>([]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialVideoId) {
      setError(null);
      aiVideoApi.getVideoById(initialVideoId)
        .then((res: any) => {
          setActiveVideoId(res.id);
          setVideoData(res);
          setTopic(res.topic || res.title || '');
          setDescription(res.description || '');
          if (res.course_id) setSelectedCourseId(res.course_id);
          setEditableScript(res.script_text || '');
          setEditableScenes(Array.isArray(res.scenes) ? res.scenes : []);
          setActiveTab('preview');
          setActiveSceneIndex(0);
        })
        .catch(() => {
          setError('Unable to load selected AI video.');
        });
    } else {
      setActiveVideoId(null);
      setVideoData(null);
      setError(null);
      setSuccessMessage(null);
      if (courses.length > 0 && !courses.some((c) => c.id === Number(selectedCourseId))) {
        setSelectedCourseId(courses[0].id);
      }
    }
  }, [isOpen, initialVideoId, courses, selectedCourseId]);

  if (!isOpen) return null;

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!topic.trim()) {
      setError('Please enter a lesson topic or title.');
      return;
    }
    setError(null);
    setSuccessMessage(null);
    setGenerating(true);

    const objectives = learningObjectivesText
      .split('\n')
      .map(s => s.trim())
      .filter(s => s.length > 0);

    try {
      const res = await aiVideoApi.createVideoJob({
        topic: topic.trim(),
        description: description.trim() || undefined,
        learning_objectives: objectives.length > 0 ? objectives : undefined,
        difficulty,
        target_duration_seconds: durationSeconds,
        course_id: selectedCourseId ? Number(selectedCourseId) : undefined,
      });

      setActiveVideoId(res.video_id);
      
      // Fetch full generated record
      const full = await aiVideoApi.getVideoById(res.video_id);
      setVideoData(full);
      setEditableScript(full.script_text || '');
      setEditableScenes(full.scenes || []);
      setActiveSceneIndex(0);
      setActiveTab('preview');
      setSuccessMessage('AI educational video generated! Review narration, storyboard, and approve below.');
    } catch (err: any) {
      setError(err?.response?.data?.detail || err?.message || 'Failed to generate video lesson. Please retry.');
    } finally {
      setGenerating(false);
    }
  };

  const handleSaveScriptEdits = async () => {
    if (!activeVideoId) return;
    setSavingEdit(true);
    setError(null);
    try {
      const res = await aiVideoApi.editVideo(activeVideoId, {
        script_text: editableScript,
        scenes: editableScenes
      });
      setVideoData((prev: any) => ({
        ...prev,
        script_text: res.script_text,
        scenes: res.scenes,
        video_url: res.video_url
      }));
      setSuccessMessage('Script & Storyboard edits saved successfully.');
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to save edits.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleRegenerateScene = async (sceneNumber: number) => {
    if (!activeVideoId) return;
    setRegeneratingSceneNum(sceneNumber);
    setError(null);
    try {
      const res = await aiVideoApi.regenerateScene(activeVideoId, {
        scene_number: sceneNumber,
        specific_instruction: `Enhance visual clarity and beginner comprehension for Scene ${sceneNumber}`
      });
      setEditableScenes(res.scenes);
      setVideoData((prev: any) => ({ ...prev, scenes: res.scenes }));
      setSuccessMessage(`Scene #${sceneNumber} regenerated successfully.`);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to regenerate scene.');
    } finally {
      setRegeneratingSceneNum(null);
    }
  };

  const handleReviewDecision = async (approved: boolean) => {
    if (!activeVideoId) return;
    setError(null);
    try {
      const res = await aiVideoApi.reviewVideo(activeVideoId, {
        approved,
        rejection_reason: approved ? undefined : 'Instructor requested further revisions.'
      });
      setVideoData((prev: any) => ({ ...prev, status: res.job_status }));
      setSuccessMessage(approved ? 'Video approved! You can now publish it to enrolled students.' : 'Video marked as rejected.');
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to update review status.');
    }
  };

  const handlePublish = async () => {
    if (!activeVideoId || !selectedCourseId) return;
    setPublishing(true);
    setError(null);

    try {
      const res = await aiVideoApi.publishVideo(activeVideoId, {
        course_id: Number(selectedCourseId)
      });
      setSuccessMessage(res.message || 'AI Video Lesson published successfully!');
      setVideoData((prev: any) => ({ ...prev, status: 'published' }));
      if (onCreated) {
        onCreated();
      }
      setTimeout(() => {
        onClose();
      }, 2000);
    } catch (err: any) {
      setError(err?.response?.data?.detail || 'Failed to publish module to course.');
    } finally {
      setPublishing(false);
    }
  };

  const activeScene = editableScenes?.[activeSceneIndex];

  const modalContent = (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-md overflow-hidden"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="ai-video-creator-modal-title"
        tabIndex={-1}
        className="bg-[#1C1F1D] border border-[#2C312E] rounded-3xl max-w-5xl w-full max-h-[calc(100dvh-1.5rem)] sm:max-h-[calc(100dvh-2.5rem)] flex flex-col shadow-2xl overflow-hidden card-3d-shadow outline-none"
      >
        {/* Header */}
        <div className="shrink-0 p-4 sm:p-5 border-b border-[#2C312E] flex items-center justify-between gap-3 bg-gradient-to-r from-[#111622] via-[#0D111A] to-[#0A0D14]">
          <div className="flex items-center space-x-3 min-w-0">
            <div className="w-10 h-10 shrink-0 rounded-2xl bg-[#0EA5E9]/15 border border-[#0EA5E9]/30 flex items-center justify-center text-[#38BDF8] shadow-glow-blue">
              <Sparkles className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h3 id="ai-video-creator-modal-title" className="text-base font-extrabold text-white tracking-tight flex items-center flex-wrap gap-2">
                <span>AI Educational Video Creator Studio</span>
                <span className="px-2 py-0.5 rounded-full bg-[#0EA5E9]/20 text-[#38BDF8] text-[10px] font-mono font-bold whitespace-nowrap">
                  GEMINI 2.5 + OPENCV ASSEMBLY
                </span>
              </h3>
              <p className="text-xs text-[#5C6660] truncate">Design, review, and publish grounded multimedia video lessons</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI video creator modal"
            className="w-8 h-8 shrink-0 rounded-xl bg-white/5 hover:bg-white/10 text-[#5C6660] hover:text-white flex items-center justify-center transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 min-h-0 p-4 sm:p-6 overflow-y-auto overflow-x-hidden overscroll-contain space-y-5">
          {error && (
            <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center space-x-2 animate-fade-in">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
              <span>{error}</span>
            </div>
          )}

          {successMessage && (
            <div className="p-3.5 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs flex items-center space-x-2 animate-fade-in">
              <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />
              <span>{successMessage}</span>
            </div>
          )}

          {/* Form Step: When not in active studio */}
          {!videoData ? (
            <form onSubmit={handleGenerate} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-[#F4EBDD]/85 uppercase tracking-wider mb-1.5">
                  Lesson Title & Topic *
                </label>
                <input
                  type="text"
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  placeholder="e.g., QuickSort Partitioning Logic, Linked List Pointer Reversal, Photosynthesis Phase 1"
                  className="w-full bg-[#242825] border border-[#2C312E] rounded-xl px-4 py-3 text-sm text-white placeholder-[#5C6660] focus:outline-none focus:border-[#0EA5E9] transition-colors"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#F4EBDD]/85 uppercase tracking-wider mb-1.5">
                  Detailed Lesson Description (Optional)
                </label>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Provide context, formulas to cover, or specific algorithms to emphasize..."
                  rows={2}
                  className="w-full bg-[#242825] border border-[#2C312E] rounded-xl px-4 py-2.5 text-xs text-white placeholder-[#5C6660] focus:outline-none focus:border-[#0EA5E9] transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-[#F4EBDD]/85 uppercase tracking-wider mb-1.5">
                  Learning Objectives (One per line)
                </label>
                <textarea
                  value={learningObjectivesText}
                  onChange={(e) => setLearningObjectivesText(e.target.value)}
                  placeholder="1. Understand pivot partition boundaries&#10;2. Analyze average O(N log N) runtime&#10;3. Identify worst-case recursion pitfalls"
                  rows={2}
                  className="w-full bg-[#242825] border border-[#2C312E] rounded-xl px-4 py-2.5 text-xs text-white placeholder-[#5C6660] focus:outline-none focus:border-[#0EA5E9] transition-colors font-mono"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-bold text-[#F4EBDD]/85 uppercase tracking-wider mb-1.5">
                    Student Difficulty
                  </label>
                  <select
                    value={difficulty}
                    onChange={(e) => setDifficulty(e.target.value)}
                    className="w-full bg-[#242825] border border-[#2C312E] rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#0EA5E9]"
                  >
                    <option value="Beginner">Beginner (Foundations & Intuition)</option>
                    <option value="Intermediate">Intermediate (Core Mechanics)</option>
                    <option value="Advanced">Advanced (Rigorous Proofs & Edge Cases)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#F4EBDD]/85 uppercase tracking-wider mb-1.5">
                    Target Video Duration
                  </label>
                  <select
                    value={durationSeconds}
                    onChange={(e) => setDurationSeconds(Number(e.target.value))}
                    className="w-full bg-[#242825] border border-[#2C312E] rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#0EA5E9]"
                  >
                    <option value={30}>30 Seconds (Micro-Lesson)</option>
                    <option value={45}>45 Seconds (Concise Breakdown)</option>
                    <option value={60}>60 Seconds (Standard 4-Scene)</option>
                    <option value={90}>90 Seconds (Deep Dive)</option>
                    <option value={120}>120 Seconds (Comprehensive)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-[#F4EBDD]/85 uppercase tracking-wider mb-1.5">
                    Target Course Destination
                  </label>
                  <select
                    value={selectedCourseId}
                    onChange={(e) => setSelectedCourseId(Number(e.target.value))}
                    className="w-full bg-[#242825] border border-[#2C312E] rounded-xl px-3.5 py-2.5 text-xs text-white focus:outline-none focus:border-[#0EA5E9]"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2">
                <button
                  type="submit"
                  disabled={generating || !topic.trim()}
                  className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-[#0EA5E9] via-[#38BDF8] to-[#E76F45] text-white font-extrabold text-sm flex items-center justify-center space-x-2 shadow-lg shadow-[#0EA5E9]/25 hover:opacity-95 disabled:opacity-50 transition-all cursor-pointer"
                >
                  {generating ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-white" />
                      <span>Scripting, Storyboarding & Assembling MP4 Video...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4 text-white" />
                      <span>Generate Educational Video</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          ) : (
            /* Review & Studio Mode */
            <div className="space-y-5">
              {/* Top Video Header & Status */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-2xl bg-[#242825] border border-[#2C312E]">
                <div>
                  <div className="flex items-center space-x-2">
                    <h4 className="text-base font-extrabold text-white">{videoData.title}</h4>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase ${
                      videoData.status === 'published' ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30' :
                      videoData.status === 'approved' ? 'bg-[#E76F45]/15 text-[#E76F45] dark:text-[#E6A65D] border border-[#E76F45]/30' :
                      videoData.status === 'rejected' ? 'bg-rose-500/20 text-rose-400 border border-rose-500/30' :
                      'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                    }`}>
                      STATUS: {videoData.status}
                    </span>
                  </div>
                  <p className="text-xs text-[#5C6660] mt-1">{videoData.summary || videoData.description}</p>
                </div>

                <div className="flex items-center space-x-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setVideoData(null);
                      setActiveVideoId(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-[#F4EBDD]/85 text-xs font-semibold transition-colors"
                  >
                    + New Video
                  </button>
                </div>
              </div>

              {/* Sub-Navigation Tabs */}
              <div className="flex items-center space-x-2 border-b border-[#2C312E] pb-2">
                {[
                  { id: 'preview', label: '🎬 Video & Scene Preview', icon: Play },
                  { id: 'storyboard', label: '📐 Storyboard Scenes', icon: Layers },
                  { id: 'script', label: '📝 Narration Script', icon: FileText },
                  { id: 'quiz', label: '❓ Knowledge Checks', icon: HelpCircle }
                ].map((t) => (
                  <button
                    key={t.id}
                    onClick={() => setActiveTab(t.id as any)}
                    className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 ${
                      activeTab === t.id
                        ? 'bg-[#0EA5E9] text-white shadow-glow-blue'
                        : 'text-[#5C6660] hover:text-white hover:bg-white/5'
                    }`}
                  >
                    <span>{t.label}</span>
                  </button>
                ))}
              </div>

              {/* TAB 1: PREVIEW */}
              {activeTab === 'preview' && (
                <div className="space-y-4">
                  {videoData.video_url ? (
                    <div className="rounded-2xl overflow-hidden border border-[#1E2E48] bg-black shadow-lg">
                      <video
                        controls
                        src={videoData.video_url}
                        className="w-full max-h-[380px] object-contain mx-auto"
                      >
                        {videoData.subtitles_vtt && (
                          <track
                            kind="subtitles"
                            src={`data:text/vtt;charset=utf-8,${encodeURIComponent(videoData.subtitles_vtt)}`}
                            srcLang="en"
                            label="English"
                            default
                          />
                        )}
                        Your browser does not support HTML5 video playback.
                      </video>
                      <div className="p-3 bg-[#0B0F19] border-t border-[#1E2E48] flex items-center justify-between text-xs text-[#5C6660] font-mono">
                        <span className="flex items-center space-x-1 text-emerald-400">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Genuine Playable MP4 Video Assembled</span>
                        </span>
                        <span>Total Runtime: {videoData.total_duration_seconds}s</span>
                      </div>
                    </div>
                  ) : (
                    <div className="p-8 text-center bg-[#0F141C] border border-[#2C312E] rounded-2xl text-[#5C6660] text-xs">
                      Video file is preparing. Switch to Storyboard or Script tabs to review scene specifications.
                    </div>
                  )}
                </div>
              )}

              {/* TAB 2: STORYBOARD SCENES */}
              {activeTab === 'storyboard' && (
                <div className="space-y-4">
                  {/* Scene selector pills */}
                  <div className="flex items-center space-x-2 overflow-x-auto pb-1 scrollbar-none">
                    {editableScenes.map((sc: any, idx: number) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setActiveSceneIndex(idx)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all whitespace-nowrap flex items-center space-x-1.5 ${
                          activeSceneIndex === idx
                            ? 'bg-[#0EA5E9] text-white shadow-glow-blue'
                            : 'bg-[#242825] text-[#5C6660] hover:text-white border border-[#2C312E]'
                        }`}
                      >
                        <span>Scene {idx + 1}: {sc.title}</span>
                        <span className="text-[10px] opacity-75 font-mono">({sc.duration_seconds}s)</span>
                      </button>
                    ))}
                  </div>

                  {activeScene && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      {/* Visual Specification */}
                      <div className="bg-[#050811] rounded-2xl border border-[#1E2E48] p-5 space-y-3">
                        <div className="flex items-center justify-between text-[11px] text-[#5C6660] font-mono">
                          <span className="text-[#38BDF8] font-bold uppercase tracking-wider">
                            VISUAL SLIDE ({activeScene.visual_type || 'concept_card'})
                          </span>
                          <span>Timestamp: {activeScene.timestamp_marker || '00:00'}</span>
                        </div>

                        <h5 className="text-base font-bold text-white">
                          {activeScene.visual_content?.heading || activeScene.title}
                        </h5>
                        {activeScene.visual_content?.subheading && (
                          <p className="text-xs text-[#38BDF8] font-medium">
                            {activeScene.visual_content.subheading}
                          </p>
                        )}

                        {activeScene.visual_content?.code_snippet && (
                          <pre className="p-3 rounded-xl bg-[#0F141C] border border-[#2C312E] text-[11px] font-mono text-emerald-400 overflow-x-auto">
                            {activeScene.visual_content.code_snippet}
                          </pre>
                        )}

                        {activeScene.visual_content?.bullet_points && (
                          <ul className="space-y-1">
                            {activeScene.visual_content.bullet_points.map((pt: string, pIdx: number) => (
                              <li key={pIdx} className="text-xs text-[#F4EBDD]/85 flex items-start space-x-2">
                                <span className="text-[#38BDF8] font-bold">•</span>
                                <span>{pt}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {activeScene.visual_content?.highlight_box && (
                          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs font-semibold">
                            💡 {activeScene.visual_content.highlight_box}
                          </div>
                        )}
                      </div>

                      {/* Scene Narration & Regeneration Action */}
                      <div className="bg-[#242825] rounded-2xl border border-[#2C312E] p-5 flex flex-col justify-between space-y-3">
                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-white uppercase tracking-wider">
                              Voiceover Narration
                            </span>
                            <span className="text-[10px] text-[#5C6660] font-mono">
                              Scene #{activeScene.scene_number || activeSceneIndex + 1}
                            </span>
                          </div>
                          <textarea
                            value={activeScene.narration || ''}
                            onChange={(e) => {
                              const newScenes = [...editableScenes];
                              newScenes[activeSceneIndex] = {
                                ...newScenes[activeSceneIndex],
                                narration: e.target.value,
                                subtitle_text: e.target.value
                              };
                              setEditableScenes(newScenes);
                            }}
                            rows={5}
                            className="w-full bg-[#090C12] border border-white/10 rounded-xl p-3 text-xs text-[#F4EBDD] focus:outline-none focus:border-[#0EA5E9] leading-relaxed"
                          />
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-white/5">
                          <button
                            type="button"
                            onClick={() => handleRegenerateScene(activeScene.scene_number || activeSceneIndex + 1)}
                            disabled={regeneratingSceneNum !== null}
                            className="px-3 py-1.5 rounded-xl bg-[#0EA5E9]/20 hover:bg-[#0EA5E9]/30 text-[#38BDF8] text-xs font-bold transition-all flex items-center space-x-1.5 disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${regeneratingSceneNum === (activeScene.scene_number || activeSceneIndex + 1) ? 'animate-spin' : ''}`} />
                            <span>Regenerate Scene #{activeScene.scene_number || activeSceneIndex + 1}</span>
                          </button>

                          <button
                            type="button"
                            onClick={handleSaveScriptEdits}
                            disabled={savingEdit}
                            className="px-3.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-all disabled:opacity-50"
                          >
                            {savingEdit ? 'Saving...' : 'Save Changes'}
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TAB 3: FULL SCRIPT */}
              {activeTab === 'script' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-white uppercase tracking-wider">
                      Master Narration & Curriculum Script
                    </span>
                    <button
                      type="button"
                      onClick={handleSaveScriptEdits}
                      disabled={savingEdit}
                      className="px-4 py-1.5 rounded-xl bg-[#0EA5E9] hover:bg-[#38BDF8] text-white text-xs font-bold transition-all disabled:opacity-50"
                    >
                      {savingEdit ? 'Saving...' : 'Save Script Edits'}
                    </button>
                  </div>
                  <textarea
                    value={editableScript}
                    onChange={(e) => setEditableScript(e.target.value)}
                    rows={12}
                    className="w-full bg-[#0F141C] border border-[#2C312E] rounded-2xl p-4 text-xs font-mono text-[#F4EBDD] focus:outline-none focus:border-[#0EA5E9] leading-relaxed"
                  />
                </div>
              )}

              {/* TAB 4: KNOWLEDGE CHECKS */}
              {activeTab === 'quiz' && (
                <div className="space-y-3">
                  <span className="text-xs font-bold text-white uppercase tracking-wider">
                    AI Generated In-Video Comprehension Questions
                  </span>
                  <div className="space-y-3">
                    {videoData.knowledge_checks?.map((q: any, qIdx: number) => (
                      <div key={qIdx} className="p-4 rounded-2xl bg-[#242825] border border-[#2C312E] space-y-2">
                        <div className="text-xs font-bold text-white">
                          Question {qIdx + 1}: {q.question}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                          {q.options?.map((opt: string, optIdx: number) => (
                            <div
                              key={optIdx}
                              className={`p-2.5 rounded-xl text-xs border ${
                                opt === q.correct_answer
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300 font-semibold'
                                  : 'bg-[#090C12] border-white/5 text-[#5C6660]'
                              }`}
                            >
                              {opt} {opt === q.correct_answer && '✓ (Correct)'}
                            </div>
                          ))}
                        </div>
                        {q.explanation && (
                          <p className="text-[11px] text-[#5C6660] mt-1 italic">
                            Rationale: {q.explanation}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Review & Publishing Action Bar */}
              <div className="pt-3 border-t border-[#2C312E] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {/* Approval buttons */}
                <div className="flex items-center space-x-2">
                  <button
                    type="button"
                    onClick={() => handleReviewDecision(true)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 ${
                      videoData.status === 'approved' || videoData.status === 'published'
                        ? 'bg-emerald-600 text-white shadow-md shadow-emerald-600/30'
                        : 'bg-white/5 hover:bg-white/10 text-emerald-400 border border-emerald-500/30'
                    }`}
                  >
                    <ThumbsUp className="w-3.5 h-3.5" />
                    <span>Approve Video</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleReviewDecision(false)}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all flex items-center space-x-1.5 ${
                      videoData.status === 'rejected'
                        ? 'bg-rose-600 text-white'
                        : 'bg-white/5 hover:bg-white/10 text-rose-400 border border-rose-500/30'
                    }`}
                  >
                    <ThumbsDown className="w-3.5 h-3.5" />
                    <span>Reject / Request Edits</span>
                  </button>
                </div>

                {/* Course publish trigger */}
                <div className="flex items-center space-x-3">
                  <select
                    value={selectedCourseId}
                    onChange={(e) => setSelectedCourseId(Number(e.target.value))}
                    className="bg-[#242825] border border-[#2C312E] rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#0EA5E9]"
                  >
                    {courses.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    onClick={handlePublish}
                    disabled={publishing || (videoData.status !== 'approved' && videoData.status !== 'ready_for_review')}
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-extrabold text-xs transition-all shadow-md shadow-emerald-600/25 flex items-center space-x-2 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                  >
                    {publishing ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin text-white" />
                        <span>Publishing to Course...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-3.5 h-3.5" />
                        <span>Publish as Course Module</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalContent, document.body) : modalContent;
};
