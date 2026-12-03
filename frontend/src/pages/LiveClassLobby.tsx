import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { StatePanel } from '../components/common/StatePanel';
import {
  Camera, CameraOff, Mic, MicOff, Video, Users, UserCheck,
  ArrowRight, Shield, AlertCircle, Sparkles, BookOpen, RefreshCw
} from 'lucide-react';

import { buildApiUrl, getStoredToken } from '../services/api';

interface ClassLobbyDetails {
  class_id: number;
  title: string;
  teacher_name: string;
  course_title?: string;
  module_title?: string;
  class_code: string;
  join_token: string;
  status: string;
  mode?: 'webrtc' | 'zoom';
  zoom_available?: boolean;
  zoom_join_url?: string | null;
}

export const LiveClassLobby: React.FC = () => {
  const { joinToken } = useParams<{ joinToken: string }>();
  const navigate = useNavigate();
  const { user } = useAuth();

  const [classDetails, setClassDetails] = useState<ClassLobbyDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Media Device Toggles & Error State
  const [cameraActive, setCameraActive] = useState(true);
  const [micActive, setMicActive] = useState(true);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [joinSubmitting, setJoinSubmitting] = useState(false);

  // Local Preview Video Stream
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    if (joinToken) {
      validateClassToken(joinToken);
    }
    return () => {
      stopPreviewStream();
    };
  }, [joinToken]);

  useEffect(() => {
    if (cameraActive) {
      startPreviewStream();
    } else {
      stopPreviewStream();
    }
  }, [cameraActive]);

  const validateClassToken = async (tokenStr: string) => {
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl('/api/v1/live-classes/validate-join'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : ''
        },
        body: JSON.stringify({ token_or_code: tokenStr })
      });

      const data = await res.json();
      if (res.ok && data.valid) {
        setClassDetails(data);
      } else {
        setError(data.error_message || 'Class code or link not valid.');
      }
    } catch (e) {
      setError('Unable to connect to live classroom server.');
    } finally {
      setLoading(false);
    }
  };

  const startPreviewStream = async () => {
    setMediaError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaError('Camera preview is not supported in this browser context. You can still join with camera off.');
      setCameraActive(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      mediaStreamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
    } catch (err: any) {
      console.warn('Camera preview access denied or unavailable:', err);
      const name = err?.name || '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setMediaError('Camera permission denied. Allow camera access in your browser or join with camera off.');
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setMediaError('No camera device detected. You can still join the classroom without video.');
      } else {
        setMediaError('Camera is currently unavailable or in use by another app. You can still join with camera off.');
      }
      setCameraActive(false);
    }
  };

  const stopPreviewStream = () => {
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  };

  const handleJoinClass = async () => {
    if (!classDetails || joinSubmitting) return;
    setJoinSubmitting(true);
    setError(null);

    try {
      const token = getStoredToken();
      if (user?.role === 'student') {
        const res = await fetch(buildApiUrl(`/api/v1/live-classes/${classDetails.class_id}/join`), {
          method: 'POST',
          headers: { Authorization: token ? `Bearer ${token}` : '' }
        });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          throw new Error(errData.detail || 'Unable to join this live class session.');
        }
      }

      // Save user media preferences in sessionStorage for classroom initialization
      sessionStorage.setItem(`live_cam_${classDetails.join_token}`, cameraActive ? 'true' : 'false');
      sessionStorage.setItem(`live_mic_${classDetails.join_token}`, micActive ? 'true' : 'false');

      navigate(`/live/${classDetails.join_token}/room`);
    } catch (err: any) {
      console.error('Error joining class session:', err);
      setError(err.message || 'Unable to join class session.');
    } finally {
      setJoinSubmitting(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-3xl mx-auto py-16">
        <StatePanel
          variant="loading"
          title="Validating live classroom permissions"
          message="Checking enrollment, session status, and delivery mode..."
        />
      </div>
    );
  }

  if (error || !classDetails) {
    return (
      <div className="max-w-xl mx-auto my-16 space-y-4">
        <StatePanel
          variant="error"
          title="Unable to Join Class"
          message={error || 'This live class is currently unavailable.'}
          actionLabel="Return to Live Classes"
          onAction={() => navigate('/live')}
        />
      </div>
    );
  }

  return (
    <div className="max-w-4xl mx-auto py-8 space-y-8">
      {/* Header Info */}
      <div className="rounded-2xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-6 md:p-8 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-600 dark:text-emerald-400 text-xs font-bold tracking-wide uppercase">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span>LIVE CLASSROOM READY</span>
            </span>
            <h1 className="text-2xl md:text-3xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{classDetails.title}</h1>
            <p className="text-sm text-[#5C6660] dark:text-[#A39B8E]">Instructor: <span className="text-[#1D2421] dark:text-[#F4EBDD] font-semibold">{classDetails.teacher_name}</span></p>
          </div>

          <div className="text-right font-mono text-xs space-y-1 bg-[#EFE3D0] dark:bg-[#242825] px-4 py-2.5 rounded-xl border border-[#E2D5C1] dark:border-[#2C312E]">
            <p className="text-[#5C6660] dark:text-[#A39B8E]">Class Code: <span className="text-[#E76F45] dark:text-[#E6A65D] font-bold">{classDetails.class_code}</span></p>
            <p className="text-[#5C6660] dark:text-[#A39B8E]">Topic: <span className="text-[#1D2421] dark:text-[#F4EBDD] font-medium">{classDetails.course_title || 'General Lecture'}</span></p>
            <p className="text-[#5C6660] dark:text-[#A39B8E]">Mode: <span className="text-[#1D2421] dark:text-[#F4EBDD] font-semibold uppercase">{classDetails.mode === 'zoom' ? 'Zoom Meeting' : 'Native WebRTC'}</span></p>
          </div>
        </div>
      </div>

      {mediaError && (
        <div className="p-4 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{mediaError}</span>
          </div>
          <button
            type="button"
            onClick={() => { setCameraActive(true); startPreviewStream(); }}
            className="px-3 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 font-bold flex items-center gap-1 shrink-0"
          >
            <RefreshCw className="w-3 h-3" />
            <span>Retry Camera</span>
          </button>
        </div>
      )}

      {/* Lobby Device Setup Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
        {/* Camera Preview Box */}
        <div className="relative rounded-2xl bg-[#121413] border border-[#E2D5C1] dark:border-[#2C312E] overflow-hidden shadow-lg flex flex-col justify-between aspect-video md:aspect-auto min-h-[300px]">
          {cameraActive ? (
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover transform -scale-x-100"
            />
          ) : (
            <div className="w-full h-64 md:h-full flex flex-col items-center justify-center p-6 text-center space-y-3 bg-[#121413]">
              <div className="w-16 h-16 rounded-2xl bg-[#1C1F1D] border border-[#2C312E] flex items-center justify-center text-[#5C6660]">
                <CameraOff className="w-8 h-8" />
              </div>
              <p className="text-xs text-[#5C6660] max-w-xs">
                Camera is <span className="text-[#F4EBDD] font-semibold">OFF</span>. You can still join and participate in the live classroom normally.
              </p>
            </div>
          )}

          {/* Device Controls Overlay */}
          <div className="p-4 bg-gradient-to-t from-[#121413] via-[#121413]/80 to-transparent flex items-center justify-center gap-4 z-10">
            <button
              type="button"
              onClick={() => setCameraActive(!cameraActive)}
              className={`interactive-btn p-3 rounded-full border transition-all ${cameraActive
                  ? 'bg-[#1C1F1D] border-[#2C312E] text-emerald-400 hover:bg-[#242825] shadow-lg'
                  : 'bg-rose-500/20 border-rose-500/40 text-rose-400 hover:bg-rose-500/30'
                }`}
              title={cameraActive ? 'Turn Camera Off' : 'Turn Camera On'}
            >
              {cameraActive ? <Camera className="w-5 h-5" /> : <CameraOff className="w-5 h-5" />}
            </button>

            <button
              type="button"
              onClick={() => setMicActive(!micActive)}
              className={`interactive-btn p-3 rounded-full border transition-all ${micActive
                  ? 'bg-[#1C1F1D] border-[#2C312E] text-emerald-400 hover:bg-[#242825] shadow-lg'
                  : 'bg-rose-500/20 border-rose-500/40 text-rose-400 hover:bg-rose-500/30'
                }`}
              title={micActive ? 'Mute Microphone' : 'Unmute Microphone'}
            >
              {micActive ? <Mic className="w-5 h-5" /> : <MicOff className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {/* Classroom Info & Join Action */}
        <div className="rounded-2xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] p-6 md:p-8 shadow-sm flex flex-col justify-between space-y-6">
          <div className="space-y-4">
            <h3 className="text-lg font-bold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2">
              <Shield className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
              <span>Privacy & Classroom Policies</span>
            </h3>

            <div className="space-y-3.5 text-xs text-[#5C6660] dark:text-[#A39B8E] leading-relaxed">
              <div className="flex items-start gap-3">
                <span className="w-2 h-2 rounded-full bg-[#EFE3D0]0 mt-1.5 shrink-0" />
                <p>
                  <strong className="text-[#1D2421] dark:text-[#F4EBDD]">No Raw Video Storage:</strong> Student webcam feeds are processed locally for affective engagement state metrics only.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <span className="w-2 h-2 rounded-full bg-[#EFE3D0]0 mt-1.5 shrink-0" />
                <p>
                  <strong className="text-[#1D2421] dark:text-[#F4EBDD]">Camera Optional:</strong> Joining with Camera OFF sets telemetry to <code className="px-1.5 py-0.5 rounded bg-[#EFE3D0] dark:bg-[#242825] text-[#E76F45] dark:text-[#E6A65D] font-semibold border border-[#E2D5C1] dark:border-[#2C312E]">UNKNOWN</code> without restricting classroom access.
                </p>
              </div>

              <div className="flex items-start gap-3">
                <span className="w-2 h-2 rounded-full bg-[#EFE3D0]0 mt-1.5 shrink-0" />
                <p>
                  <strong className="text-[#1D2421] dark:text-[#F4EBDD]">Real-Time Interaction:</strong> Ask questions, participate in micro-quizzes, and use Socratic AI Tutor anytime.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3 pt-4 border-t border-[#E2D5C1] dark:border-[#2C312E]">
            <button
              onClick={handleJoinClass}
              className="interactive-btn w-full py-4 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-sm shadow-sm transition-all flex items-center justify-center gap-2"
            >
              <span>JOIN LIVE CLASSROOM</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <button
              onClick={() => navigate('/live')}
              className="interactive-btn w-full py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#EFE3D0] dark:hover:bg-[#242825]0/20 border border-[#E2D5C1] dark:border-[#2C312E] text-[#5C6660] dark:text-[#F4EBDD]/85 hover:text-[#1D2421] dark:hover:text-[#F4EBDD] text-xs font-bold transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LiveClassLobby;
