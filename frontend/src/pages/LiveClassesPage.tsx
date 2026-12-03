import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { getStoredToken, clearStoredToken, buildApiUrl } from '../services/api';
import { StatePanel } from '../components/common/StatePanel';
import { PageHeader } from '../components/common/PageHeader';
import { Modal } from '../components/common/Modal';
import {
  BlurText,
  MagnetButton,
  SpotlightCard,
  StaggerGrid,
  StaggerItem,
} from '../components/common/ReactBitsPrimitives';
import {
  Video, Plus, Copy, Check, Clock, Users, Play,
  ArrowRight, Sparkles, BookOpen, AlertCircle, Link as LinkIcon, Radio
} from 'lucide-react';

interface LiveClassItem {
  id: number;
  title: string;
  teacher_name: string;
  course_title?: string;
  module_title?: string;
  class_code: string;
  join_token: string;
  join_url: string;
  scheduled_at: string;
  status: string;
  mode?: 'webrtc' | 'zoom';
  active_participants_count?: number;
  zoom_available?: boolean;
  zoom_join_url?: string | null;
}

interface LiveClassCapabilities {
  default_mode: 'webrtc' | 'zoom';
  webrtc: { available: boolean; label: string };
  zoom: { configured: boolean; available: boolean; mode: string; reason: string };
}

export const LiveClassesPage: React.FC = () => {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [classes, setClasses] = useState<LiveClassItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [capabilities, setCapabilities] = useState<LiveClassCapabilities | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // Join Modal States
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [joinInput, setJoinInput] = useState('');
  const [joinError, setJoinError] = useState<string | null>(null);

  // Create Class Modal States
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [selectedMode, setSelectedMode] = useState<'webrtc' | 'zoom'>('webrtc');
  const [createLoading, setCreateLoading] = useState(false);
  const [createdClassInfo, setCreatedClassInfo] = useState<LiveClassItem | null>(null);

  useEffect(() => {
    document.title = 'EduFlow | Live Classroom';
    fetchClasses();
    fetchCapabilities();
  }, []);

  const fetchCapabilities = async () => {
    try {
      const token = getStoredToken();
      if (!token) return;
      const res = await fetch(buildApiUrl('/api/v1/live-classes/capabilities'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setCapabilities(data);
      }
    } catch (e) {
      console.warn('Unable to fetch live class capabilities:', e);
    }
  };

  const fetchClasses = async () => {
    setLoading(true);
    setFetchError(null);
    try {
      const token = getStoredToken();
      if (!token) {
        setFetchError('Please sign in to view live classroom sessions.');
        return;
      }
      const res = await fetch(buildApiUrl('/api/v1/live-classes'), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Failed to load live classes (Status ${res.status})`);
      }
      const data = await res.json();
      setClasses(data);
    } catch (e: any) {
      console.error('Error fetching live classes:', e);
      setFetchError(e.message || 'Unable to load live classroom sessions.');
    } finally {
      setLoading(false);
    }
  };

  const handleCopyLink = (tokenOrUrl: string, code: string) => {
    const fullUrl = `${window.location.origin}/live/${tokenOrUrl}`;
    navigator.clipboard.writeText(`Class Code: ${code} | Link: ${fullUrl}`);
    setCopiedToken(code);
    setTimeout(() => setCopiedToken(null), 3000);
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setJoinError(null);
    if (!joinInput.trim()) return;

    try {
      const token = getStoredToken();
      let codeOrToken = joinInput.trim();
      if (codeOrToken.includes('/live/')) {
        codeOrToken = codeOrToken.split('/live/')[1].split('/')[0];
      }

      const res = await fetch(buildApiUrl('/api/v1/live-classes/validate-join'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : ''
        },
        body: JSON.stringify({ token_or_code: codeOrToken })
      });

      const data = await res.json();
      if (res.ok && data.valid) {
        navigate(`/live/${data.join_token}`);
      } else {
        setJoinError(data.error_message || 'Invalid class code or link.');
      }
    } catch (err) {
      setJoinError('Unable to validate class code. Please try again.');
    }
  };

  const [createError, setCreateError] = useState<string | null>(null);

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setCreateError('Class Title is required.');
      return;
    }

    const token = getStoredToken();
    if (!token) {
      setCreateError('Your session has expired. Please log in again.');
      setTimeout(() => navigate('/login'), 1500);
      return;
    }

    setCreateLoading(true);

    try {
      const res = await fetch(buildApiUrl('/api/v1/live-classes'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          title: trimmedTitle,
          description: description.trim(),
          start_now: true,
          mode: selectedMode,
        })
      });

      if (res.status === 401) {
        clearStoredToken();
        setCreateError('Your session has expired. Please log in again.');
        setTimeout(() => navigate('/login'), 1500);
        return;
      }

      if (res.status === 403) {
        setCreateError('You do not have permission to start an online class.');
        return;
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `Unable to create the class. Please try again. (Status ${res.status})`);
      }

      const data = await res.json();
      const roomToken = data.join_token || data.room_id || data.join_code;
      
      setShowCreateModal(false);
      navigate(`/live/${roomToken}/room`);
    } catch (err: any) {
      console.error('Create class error:', err);
      setCreateError(err.message || 'Unable to create class. Backend server is unavailable.');
    } finally {
      setCreateLoading(false);
    }
  };

  return (
    <div className="space-y-8 max-w-7xl mx-auto pb-12 font-sans">
      <PageHeader
        palette="warm"
        kicker="EDUFLOW LIVE • SYNCHRONOUS CLASSROOM ENGINE"
        kickerIcon={<Sparkles className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />}
        title={<BlurText as="span" text="Online Live Classrooms" />}
        subtitle="Host interactive live sessions with real-time engagement analytics, Socratic AI assistance, micro-quizzes, and privacy-first browser-local monitoring."
        actions={
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={() => setShowJoinModal(true)}
              className="interactive-btn px-5 py-2.5 rounded-full bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] text-[#1D2421] dark:text-[#F4EBDD] border border-[#D5C5AE] dark:border-[#3B423E] text-sm font-semibold transition-all flex items-center gap-2 shadow-sm"
            >
              <LinkIcon className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>Join with Link / Code</span>
            </button>

            {user?.role === 'teacher' && (
              <MagnetButton>
                <button
                  onClick={() => {
                    setCreatedClassInfo(null);
                    setTitle('');
                    setDescription('');
                    setCreateError(null);
                    setShowCreateModal(true);
                  }}
                  className="interactive-btn px-5 py-2.5 rounded-full bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-sm font-extrabold transition-all flex items-center gap-2 shadow-sm"
                >
                  <Plus className="w-4 h-4 stroke-[2.5]" />
                  <span>Start Online Class</span>
                </button>
              </MagnetButton>
            )}
          </div>
        }
      />

      {/* Class List Section */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2.5 tracking-tight">
            <div className="p-1.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D]">
              <Video className="w-5 h-5" />
            </div>
            <span>Active &amp; Upcoming Sessions</span>
          </h2>
          {!loading && !fetchError && (
            <span className="px-3 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[11px] font-mono font-bold text-[#253B35] dark:text-[#E6A65D]">
              {classes.length} Session{classes.length === 1 ? '' : 's'}
            </span>
          )}
        </div>

        {loading ? (
          <StatePanel
            variant="loading"
            title="Loading live classroom sessions"
            message="Fetching active and upcoming live classrooms..."
          />
        ) : fetchError ? (
          <StatePanel
            variant="error"
            title="Unable to load live classes"
            message={fetchError}
            actionLabel="Retry"
            onAction={fetchClasses}
          />
        ) : classes.length === 0 ? (
          <StatePanel
            variant="empty"
            title="No active live classes"
            message="Join a live class using a shareable link or code, or start a new live class as an instructor."
            actionLabel="Join with Link / Code"
            onAction={() => setShowJoinModal(true)}
          />
        ) : (
          <StaggerGrid className="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-6">
            {classes.map((cls) => (
              <StaggerItem key={cls.id}>
                <SpotlightCard
                  spotlightColor="rgba(231, 111, 69, 0.1)"
                  className="group h-full rounded-2xl bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45]/60 dark:hover:border-[#E6A65D]/50 p-6 shadow-[0_6px_22px_-10px_rgba(37,59,53,0.12)] dark:shadow-none transition-colors duration-200"
                >
                  <div className="flex flex-col justify-between h-full space-y-6">
                    <div className="space-y-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-mono font-bold tracking-wide uppercase border ${
                            cls.status === 'LIVE'
                              ? 'bg-[#E76F45]/12 text-[#C84E26] dark:bg-rose-500/15 dark:text-rose-400 border-[#E76F45]/35 dark:border-rose-500/30'
                              : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#E5DCCD] border-[#D5C5AE] dark:border-[#3B423E]'
                          }`}
                        >
                          <span
                            className={`w-2 h-2 rounded-full ${
                              cls.status === 'LIVE'
                                ? 'bg-rose-500 animate-pulse motion-reduce:animate-none'
                                : 'bg-[#D9A441]'
                            }`}
                          />
                          {cls.status}
                        </span>
                        <span className="text-xs font-mono font-bold text-[#253B35] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] px-2.5 py-0.5 rounded-md">
                          Code: {cls.class_code}
                        </span>
                      </div>

                      <div>
                        <h3 className="font-display text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors line-clamp-1">
                          {cls.title}
                        </h3>
                        <p className="text-xs font-medium text-[#5C6660] dark:text-[#A39B8E] mt-1">
                          Instructor: <span className="text-[#1D2421] dark:text-[#E5DCCD] font-semibold">{cls.teacher_name}</span>
                        </p>
                      </div>

                      <div className="space-y-2 text-xs text-[#5C6660] dark:text-[#A39B8E] pt-1">
                        {cls.course_title && (
                          <div className="flex items-center gap-2">
                            <BookOpen className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D] shrink-0" />
                            <span className="truncate">{cls.course_title}</span>
                          </div>
                        )}
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 font-mono">
                            <Clock className="w-3.5 h-3.5 text-[#5C6660] dark:text-[#A39B8E] shrink-0" />
                            <span>{new Date(cls.scheduled_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="px-2 py-0.5 rounded-md bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[10px] font-mono font-bold uppercase text-[#253B35] dark:text-[#E5DCCD] inline-flex items-center gap-1">
                              <Radio className="w-3 h-3 text-[#E76F45] dark:text-[#E6A65D]" />
                              {cls.mode === 'zoom' ? 'Zoom' : 'WebRTC'}
                            </span>
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums">
                              <Users className="w-3.5 h-3.5" />
                              {cls.active_participants_count ?? 0}
                            </span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E] flex items-center justify-between gap-3">
                      <button
                        onClick={() => handleCopyLink(cls.join_token, cls.class_code)}
                        className="interactive-btn px-3 py-1.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#1D2421] dark:text-[#F4EBDD] text-xs font-semibold transition-colors flex items-center gap-1.5"
                        title="Copy Shareable Link"
                      >
                        {copiedToken === cls.class_code ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                            <span className="text-emerald-700 dark:text-emerald-400">Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
                            <span>Copy Link</span>
                          </>
                        )}
                      </button>

                      <button
                        onClick={() => navigate(cls.status === 'LIVE' ? `/live/${cls.join_token}/room` : `/live/${cls.join_token}`)}
                        className={`interactive-btn px-4 py-1.5 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 shadow-sm ${
                          cls.status === 'LIVE'
                            ? 'bg-rose-600 hover:bg-rose-700 text-white border-transparent'
                            : 'bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white border-transparent'
                        }`}
                      >
                        <span>{cls.status === 'LIVE' ? 'Join Live Room' : 'Enter Lobby'}</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </SpotlightCard>
              </StaggerItem>
            ))}
          </StaggerGrid>
        )}
      </div>

      {/* JOIN CLASS MODAL */}
      <Modal
        isOpen={showJoinModal}
        onClose={() => setShowJoinModal(false)}
        titleId="join-class-modal-title"
        title="Join Live Class"
        subtitle="Paste an invitation URL or enter a 6-character class code."
        maxWidthClass="max-w-md"
        closeLabel="Close join class modal"
      >
        <form onSubmit={handleJoinSubmit} className="space-y-4">
          <div className="space-y-2">
            <label htmlFor="join-class-input" className="text-xs font-bold text-[#5C6660] dark:text-[#E5DCCD] uppercase tracking-wider">
              Paste Class Link or Enter Code
            </label>
            <input
              id="join-class-input"
              type="text"
              placeholder="e.g. ML2026A or https://app/live/token"
              value={joinInput}
              onChange={(e) => setJoinInput(e.target.value)}
              className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-4 py-3 text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] text-sm focus:outline-none focus:border-[#E76F45] transition-colors"
            />
          </div>

          {joinError && (
            <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{joinError}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowJoinModal(false)}
              className="interactive-btn px-4 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#5C6660] dark:text-[#E5DCCD] text-xs font-bold transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="interactive-btn px-5 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold shadow-sm"
            >
              Join Class
            </button>
          </div>
        </form>
      </Modal>

      {/* CREATE CLASS MODAL */}
      <Modal
        isOpen={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        titleId="create-class-modal-title"
        title="Start Online Class"
        subtitle="Launch a synchronous Native WebRTC classroom session."
        maxWidthClass="max-w-lg"
        closeLabel="Close start class modal"
      >
        {createdClassInfo ? (
          <div className="space-y-6">
            <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-sm flex items-center gap-3">
              <Check className="w-5 h-5 shrink-0" />
              <div>
                <p className="font-bold">Live Classroom Created!</p>
                <p className="text-xs opacity-90">Class is now LIVE and accepting students.</p>
              </div>
            </div>

            <div className="p-4 bg-[#EFE3D0] dark:bg-[#242825] rounded-xl border border-[#D5C5AE] dark:border-[#2C312E] space-y-3">
              <div className="flex justify-between items-center text-sm">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">Class 6-Digit PIN:</span>
                <span className="font-mono text-[#E76F45] dark:text-[#E6A65D] font-extrabold text-base bg-[#FAF6EE] dark:bg-[#1C1F1D] px-2.5 py-0.5 rounded border border-[#D5C5AE] dark:border-[#2C312E]">
                  {createdClassInfo.class_code}
                </span>
              </div>
              <div className="flex justify-between items-center text-sm">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">Shareable Direct Link:</span>
                <span className="font-mono text-xs text-[#1D2421] dark:text-[#F4EBDD] truncate max-w-[200px]">
                  {`${window.location.origin}/live/${createdClassInfo.join_token}`}
                </span>
              </div>

              {/* QR Code Section */}
              <div className="pt-2 border-t border-[#D5C5AE] dark:border-[#2C312E] flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD]">Mobile Student QR Access</p>
                  <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">Scan with camera to join immediately</p>
                </div>
                <img
                  src={`https://api.qrserver.com/v1/create-qr-code/?size=100x100&data=${encodeURIComponent(`${window.location.origin}/live/${createdClassInfo.join_token}`)}`}
                  alt="Student Join QR Code"
                  className="w-16 h-16 rounded border border-[#D5C5AE] dark:border-[#2C312E] bg-white p-1"
                />
              </div>
            </div>

            <div className="flex justify-between gap-3">
              <button
                onClick={() => handleCopyLink(createdClassInfo.join_token, createdClassInfo.class_code)}
                className="interactive-btn flex-1 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#1D2421] dark:text-[#F4EBDD] text-xs font-bold transition-colors flex items-center justify-center gap-2"
              >
                <Copy className="w-4 h-4 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>{copiedToken ? 'Copied Link!' : 'Copy Invitation'}</span>
              </button>

              <button
                onClick={() => navigate(`/live/${createdClassInfo.join_token}/room`)}
                className="interactive-btn flex-1 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold shadow-sm flex items-center justify-center gap-2 transition-all"
              >
                <Play className="w-4 h-4 fill-white" />
                <span>Launch Live Classroom</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleCreateSubmit} className="space-y-4">
            {createError && (
              <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2 font-mono">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
                <span>{createError}</span>
              </div>
            )}
            <div className="space-y-2">
              <label htmlFor="create-class-title" className="text-xs font-bold text-[#5C6660] dark:text-[#E5DCCD] uppercase tracking-wider">
                Class Title *
              </label>
              <input
                id="create-class-title"
                type="text"
                required
                placeholder="e.g. Deep Learning & Affective Computing Lecture"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-4 py-3 text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] text-sm focus:outline-none focus:border-[#E76F45] transition-colors"
              />
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-bold text-[#5C6660] dark:text-[#E5DCCD] uppercase tracking-wider">
                Classroom Delivery Mode
              </span>
              <div className="p-3.5 rounded-xl border bg-[#EFE3D0] dark:bg-[#242825] border-[#E76F45] text-[#1D2421] dark:text-[#F4EBDD] text-left flex items-center justify-between">
                <div>
                  <div className="text-xs font-bold">Native WebRTC</div>
                  <div className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Built-in live video &amp; telemetry</div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-[#253B35] dark:bg-[#E76F45] text-white text-[10px] font-mono font-bold uppercase">
                  Active
                </span>
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="create-class-desc" className="text-xs font-bold text-[#5C6660] dark:text-[#E5DCCD] uppercase tracking-wider">
                Optional Description
              </label>
              <textarea
                id="create-class-desc"
                rows={3}
                placeholder="Provide overview of key concepts to be covered..."
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-4 py-3 text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] text-sm focus:outline-none focus:border-[#E76F45] resize-none transition-colors"
              />
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="interactive-btn px-4 py-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#5C6660] dark:text-[#E5DCCD] text-xs font-bold transition-colors"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={createLoading}
                className="interactive-btn px-5 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold shadow-sm flex items-center gap-2 disabled:opacity-60"
              >
                {createLoading ? 'Starting...' : 'Start Now'}
              </button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};

export default LiveClassesPage;
