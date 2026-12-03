import React, { useState, useEffect, useRef } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useAffective } from '../context/AffectiveContext';
import { AffectiveMetrics, WebcamStatus } from '../types';
import { getStoredToken } from '../services/api';
import { buildApiUrl, buildApiWsUrl } from '../utils/media';
import { StatePanel } from '../components/common/StatePanel';
import { 
  Camera, CameraOff, Mic, MicOff, Monitor, StopCircle, MessageSquare, 
  HelpCircle, Users, BarChart2, Sparkles, Send, Play, AlertTriangle, 
  CheckCircle2, FileText, X, ArrowLeft, RefreshCw, Video, ExternalLink, UserCheck, Download, Search, LogOut, Upload, FileUp, Check
} from 'lucide-react';

export const DEFAULT_RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }]
};

export function extractPeerUserId(msg: any): string | null {
  const raw =
    msg?.payload?.sender_user_id ??
    msg?.sender_user_id ??
    msg?.payload?.user_id ??
    msg?.payload?.student_id;
  if (raw === undefined || raw === null || raw === '') return null;
  return String(raw);
}

export function extractTargetUserId(msg: any): string | null {
  const raw = msg?.target_user_id ?? msg?.payload?.target_user_id;
  if (raw === undefined || raw === null || raw === '') return null;
  return String(raw);
}

export function shouldHandleSignalingMessage(msg: any, localUserId: string | null): boolean {
  const senderId = extractPeerUserId(msg);
  if (senderId && localUserId && senderId === localUserId) {
    return false;
  }
  const targetId = extractTargetUserId(msg);
  if (targetId && localUserId && targetId !== localUserId) {
    return false;
  }
  return true;
}

export function cleanupPeerConnection(peers: Map<string, RTCPeerConnection>, peerId: string): boolean {
  const pc = peers.get(peerId);
  if (!pc) return false;
  pc.onconnectionstatechange = null;
  pc.oniceconnectionstatechange = null;
  pc.onicecandidate = null;
  pc.ontrack = null;
  pc.onnegotiationneeded = null;
  try {
    if (typeof pc.getReceivers === 'function') {
      pc.getReceivers().forEach((receiver) => {
        try {
          receiver.track?.stop();
        } catch {
          // ignore track stop errors on already-closed tracks
        }
      });
    }
  } catch {
    // ignore
  }
  try {
    pc.close();
  } catch {
    // ignore close errors
  }
  peers.delete(peerId);
  return true;
}

export function cleanupAllPeerConnections(peers: Map<string, RTCPeerConnection>): void {
  for (const peerId of Array.from(peers.keys())) {
    cleanupPeerConnection(peers, peerId);
  }
}

export function stopMediaStreamCleanly(stream: MediaStream | null): void {
  if (!stream) return;
  stream.getTracks().forEach((track) => {
    track.onended = null;
    try {
      track.stop();
    } catch {
      // ignore
    }
  });
}

export function closeWebSocketCleanly(ws: WebSocket | null): void {
  if (!ws) return;
  ws.onopen = null;
  ws.onerror = null;
  ws.onclose = null;
  ws.onmessage = null;
  try {
    if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
      ws.close();
    }
  } catch {
    // ignore
  }
}

export interface PeerCoordinatorContext {
  peers: Map<string, RTCPeerConnection>;
  localUserId: string | null;
  isTeacher: boolean;
  localStream: MediaStream | null;
  ws: { readyState: number; send: (data: string) => void } | null;
  peerConfig?: RTCConfiguration;
  createPeerConnection?: (config?: RTCConfiguration) => RTCPeerConnection;
  onStatusChange?: (status: 'idle' | 'connecting' | 'connected' | 'failed' | 'disconnected') => void;
  onRemoteStream?: (stream: MediaStream, peerId: string) => void;
  onPeerFailed?: (peerId: string) => void;
}

function attachPeerLifecycle(ctx: PeerCoordinatorContext, pc: RTCPeerConnection, peerId: string): void {
  pc.onconnectionstatechange = () => {
    const state = pc.connectionState;
    if (state === 'connected') {
      ctx.onStatusChange?.('connected');
    } else if (state === 'connecting') {
      ctx.onStatusChange?.('connecting');
    } else if (state === 'failed') {
      cleanupPeerConnection(ctx.peers, peerId);
      ctx.onPeerFailed?.(peerId);
      if (ctx.peers.size === 0) {
        ctx.onStatusChange?.('failed');
      }
    } else if (state === 'disconnected' || state === 'closed') {
      if (state === 'closed') {
        cleanupPeerConnection(ctx.peers, peerId);
      }
      if (ctx.peers.size === 0) {
        ctx.onStatusChange?.('disconnected');
      }
    }
  };
  pc.oniceconnectionstatechange = () => {
    if (pc.iceConnectionState === 'failed') {
      cleanupPeerConnection(ctx.peers, peerId);
      ctx.onPeerFailed?.(peerId);
      if (ctx.peers.size === 0) {
        ctx.onStatusChange?.('failed');
      }
    }
  };
}

export async function createAndSendOfferToPeer(
  ctx: PeerCoordinatorContext,
  targetPeerId: string
): Promise<RTCPeerConnection | null> {
  if (!targetPeerId || (ctx.localUserId && targetPeerId === ctx.localUserId)) {
    return null;
  }

  cleanupPeerConnection(ctx.peers, targetPeerId);

  const factory = ctx.createPeerConnection ?? ((cfg?: RTCConfiguration) => new RTCPeerConnection(cfg));
  const pc = factory(ctx.peerConfig ?? DEFAULT_RTC_CONFIG);
  ctx.peers.set(targetPeerId, pc);
  ctx.onStatusChange?.('connecting');
  attachPeerLifecycle(ctx, pc, targetPeerId);

  pc.onicecandidate = (event) => {
    if (event.candidate && ctx.ws && ctx.ws.readyState === WebSocket.OPEN) {
      ctx.ws.send(JSON.stringify({
        type: 'ICE_CANDIDATE',
        target_user_id: targetPeerId,
        sender_user_id: ctx.localUserId,
        payload: {
          candidate: event.candidate,
          sender: 'teacher',
          sender_user_id: ctx.localUserId,
          target_user_id: targetPeerId
        }
      }));
    }
  };

  if (ctx.localStream) {
    ctx.localStream.getTracks().forEach((track) => pc.addTrack(track, ctx.localStream!));
  }

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  if (ctx.ws && ctx.ws.readyState === WebSocket.OPEN) {
    ctx.ws.send(JSON.stringify({
      type: 'OFFER',
      target_user_id: targetPeerId,
      sender_user_id: ctx.localUserId,
      payload: {
        sdp: offer,
        sender: 'teacher',
        sender_user_id: ctx.localUserId,
        target_user_id: targetPeerId
      }
    }));
  }

  return pc;
}

export async function handleSignalingMessage(
  ctx: PeerCoordinatorContext,
  msg: any
): Promise<void> {
  if (!shouldHandleSignalingMessage(msg, ctx.localUserId)) {
    return;
  }

  const peerId = extractPeerUserId(msg) || (ctx.isTeacher ? 'unknown-student' : 'teacher');

  if (msg.type === 'OFFER' && !ctx.isTeacher) {
    cleanupAllPeerConnections(ctx.peers);

    const factory = ctx.createPeerConnection ?? ((cfg?: RTCConfiguration) => new RTCPeerConnection(cfg));
    const pc = factory(ctx.peerConfig ?? DEFAULT_RTC_CONFIG);
    ctx.peers.set(peerId, pc);
    ctx.onStatusChange?.('connecting');
    attachPeerLifecycle(ctx, pc, peerId);

    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        ctx.onRemoteStream?.(event.streams[0], peerId);
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate && ctx.ws && ctx.ws.readyState === WebSocket.OPEN) {
        ctx.ws.send(JSON.stringify({
          type: 'ICE_CANDIDATE',
          target_user_id: peerId,
          sender_user_id: ctx.localUserId,
          payload: {
            candidate: event.candidate,
            sender: 'student',
            sender_user_id: ctx.localUserId,
            target_user_id: peerId
          }
        }));
      }
    };

    const remoteDesc = typeof RTCSessionDescription !== 'undefined'
      ? new RTCSessionDescription(msg.payload.sdp)
      : msg.payload.sdp;
    await pc.setRemoteDescription(remoteDesc);
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);

    if (ctx.ws && ctx.ws.readyState === WebSocket.OPEN) {
      ctx.ws.send(JSON.stringify({
        type: 'ANSWER',
        target_user_id: peerId,
        sender_user_id: ctx.localUserId,
        payload: {
          sdp: answer,
          sender: 'student',
          sender_user_id: ctx.localUserId,
          target_user_id: peerId
        }
      }));
    }
  } else if (msg.type === 'ANSWER' && ctx.isTeacher) {
    const pc = ctx.peers.get(peerId);
    if (pc && msg.payload?.sdp) {
      const remoteDesc = typeof RTCSessionDescription !== 'undefined'
        ? new RTCSessionDescription(msg.payload.sdp)
        : msg.payload.sdp;
      await pc.setRemoteDescription(remoteDesc);
    }
  } else if (msg.type === 'ICE_CANDIDATE') {
    const pc = ctx.peers.get(peerId);
    if (pc && msg.payload?.candidate) {
      const candidate = typeof RTCIceCandidate !== 'undefined'
        ? new RTCIceCandidate(msg.payload.candidate)
        : msg.payload.candidate;
      await pc.addIceCandidate(candidate).catch((e) => console.warn('ICE error:', e));
    }
  }
}

export function buildTelemetryPayload(
  classId: number,
  cameraActive: boolean,
  visionStatus: WebcamStatus | string,
  metrics: AffectiveMetrics | null | undefined,
  timestampSeconds?: number
) {
  if (
    !cameraActive ||
    visionStatus !== 'CONNECTED' ||
    !metrics ||
    metrics.primary_state === 'INSUFFICIENT_DATA' ||
    metrics.attention == null ||
    metrics.engagement == null ||
    metrics.confusion == null
  ) {
    return null;
  }

  return {
    class_id: classId,
    timestamp_seconds: timestampSeconds ?? (Math.floor(Date.now() / 1000) % 3600),
    attention: metrics.attention,
    confusion: metrics.confusion,
    boredom: metrics.boredom ?? 0.0,
    engagement: metrics.engagement,
    distraction: metrics.distraction ?? 0.0,
    cognitive_load: metrics.cognitive_load ?? 0.0,
    webcam_active: true,
    primary_state: metrics.primary_state
  };
}

interface ClassAnalyticsData {
  total_participants: number;
  camera_active_count: number;
  avg_engagement: number;
  avg_focus: number;
  avg_confusion: number;
  avg_distraction: number;
  avg_cognitive_load: number;
  engagement_timeline: { time: string; engagement: number; confusion: number }[];
  student_cards: {
    student_id: number;
    name: string;
    email: string;
    role?: string;
    attendance_status?: string;
    connection_status?: string;
    joined_at?: string;
    engagement_score: number;
    focus_score?: number;
    confusion_score?: number;
    cognitive_load_score?: number;
    state: string;
  }[];
  confusion_hotspot_detected: boolean;
  recommended_intervention?: string;
}

export const LiveClassroomView: React.FC = () => {
  const { joinToken } = useParams<{ joinToken: string }>();
  const { user } = useAuth();
  const { metrics: affectiveMetrics, status: visionStatus, faceDetected } = useAffective();
  const navigate = useNavigate();

  // Classroom Session States
  const [classId, setClassId] = useState<number | null>(null);
  const [classTitle, setClassTitle] = useState<string>('Live Classroom');
  const [teacherName, setTeacherName] = useState<string>('Instructor');
  const [isTeacher, setIsTeacher] = useState<boolean>(false);
  const [classCode, setClassCode] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [copyNotification, setCopyNotification] = useState<string | null>(null);
  const [zoomJoinUrl, setZoomJoinUrl] = useState<string | null>(null);
  const [zoomMeetingId, setZoomMeetingId] = useState<string | null>(null);
  const [classMode, setClassMode] = useState<'webrtc' | 'zoom'>('webrtc');
  const [sessionLoading, setSessionLoading] = useState<boolean>(true);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const [sessionEnded, setSessionEnded] = useState<boolean>(false);
  const [wsStatus, setWsStatus] = useState<'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'ended'>('connecting');
  const [webrtcStatus, setWebrtcStatus] = useState<'idle' | 'connecting' | 'connected' | 'failed' | 'disconnected'>('idle');

  // Device & Stream States
  const [cameraActive, setCameraActive] = useState<boolean>(true);
  const [micActive, setMicActive] = useState<boolean>(true);

  // Active Tab for Right Side Panel
  const [activeTab, setActiveTab] = useState<'chat' | 'analytics' | 'assistant' | 'quiz'>('chat');

  // Real-Time Analytics State
  const [analytics, setAnalytics] = useState<ClassAnalyticsData | null>(null);

  // AI Assistant & Chat States
  const [messages, setMessages] = useState<{ sender: string; text: string; time: string; isAi?: boolean }[]>([]);
  const [inputMessage, setInputMessage] = useState('');
  const [assistantQuery, setAssistantQuery] = useState('');
  const [assistantResponse, setAssistantResponse] = useState<string | null>(null);
  const [assistantLoading, setAssistantLoading] = useState(false);

  // Quiz States
  const [activeQuiz, setActiveQuiz] = useState<any | null>(null);
  const [selectedAnswers, setSelectedAnswers] = useState<number[]>([]);
  const [quizSubmitted, setQuizSubmitted] = useState(false);
  const [quizResult, setQuizResult] = useState<any | null>(null);

  // AI Quiz Generator Modal States
  const [showLaunchQuizModal, setShowLaunchQuizModal] = useState(false);
  const [quizTopicInput, setQuizTopicInput] = useState('');
  const [quizDifficulty, setQuizDifficulty] = useState<'EASY' | 'MEDIUM' | 'HARD' | 'ADAPTIVE'>('MEDIUM');
  const [quizNumQuestions, setQuizNumQuestions] = useState<number>(3);
  const [quizNotesText, setQuizNotesText] = useState('');
  const [quizFileName, setQuizFileName] = useState<string | null>(null);
  const [isGeneratingQuiz, setIsGeneratingQuiz] = useState(false);
  const [showQuizPopUpBanner, setShowQuizPopUpBanner] = useState(false);

  // Post-Class, Leave & Individual Student Report Modals
  const [showLeaveModal, setShowLeaveModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [reportData, setReportData] = useState<any | null>(null);
  const [selectedStudentReport, setSelectedStudentReport] = useState<any | null>(null);
  const [showStudentReportModal, setShowStudentReportModal] = useState(false);

  // Student Roster Search
  const [studentSearchQuery, setStudentSearchQuery] = useState('');

  // Real-Time Video Broadcast States
  const [isBroadcasting, setIsBroadcasting] = useState<boolean>(false);
  const [streamMode, setStreamMode] = useState<'webcam' | 'screen'>('webcam');
  const [broadcastDuration, setBroadcastDuration] = useState<number>(0);
  const [studentHandRaised, setStudentHandRaised] = useState<boolean>(false);
  const [raisedHandsList, setRaisedHandsList] = useState<string[]>([]);
  const [recentReactions, setRecentReactions] = useState<{ id: string; emoji: string; sender: string }[]>([]);

  // Media Refs & Stream
  const websocketRef = useRef<WebSocket | null>(null);
  const wsReconnectTimerRef = useRef<any>(null);
  const wsReconnectAttemptsRef = useRef<number>(0);
  const intentionalCloseRef = useRef<boolean>(false);
  const telemetryIntervalRef = useRef<any>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);

  // Main Live Stream Video Ref & Broadcast Stream Ref
  const mainVideoRef = useRef<HTMLVideoElement | null>(null);
  const mainStreamRef = useRef<MediaStream | null>(null);
  const broadcastTimerRef = useRef<any>(null);

  // Multi-peer WebRTC & latest state refs (avoid stale closures in WS/WebRTC callbacks)
  const peerConnectionsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const knownPeersRef = useRef<Set<string>>(new Set());
  const isTeacherRef = useRef<boolean>(false);
  const isBroadcastingRef = useRef<boolean>(false);
  const streamModeRef = useRef<'webcam' | 'screen'>('webcam');
  const userRef = useRef(user);
  const classIdRef = useRef<number | null>(null);
  const teacherNameRef = useRef<string>(teacherName);
  const affectiveSnapshotRef = useRef({
    cameraActive,
    visionStatus,
    metrics: affectiveMetrics,
    faceDetected
  });

  useEffect(() => {
    isTeacherRef.current = isTeacher;
  }, [isTeacher]);

  useEffect(() => {
    isBroadcastingRef.current = isBroadcasting;
  }, [isBroadcasting]);

  useEffect(() => {
    streamModeRef.current = streamMode;
  }, [streamMode]);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    classIdRef.current = classId;
  }, [classId]);

  useEffect(() => {
    teacherNameRef.current = teacherName;
  }, [teacherName]);

  useEffect(() => {
    affectiveSnapshotRef.current = {
      cameraActive,
      visionStatus,
      metrics: affectiveMetrics,
      faceDetected
    };
  }, [cameraActive, visionStatus, affectiveMetrics, faceDetected]);

  useEffect(() => {
    const teacherFlag = user?.role === 'teacher' || user?.role === 'admin';
    setIsTeacher(teacherFlag);
    isTeacherRef.current = teacherFlag;
    userRef.current = user;
    if (joinToken) {
      intentionalCloseRef.current = false;
      initClassroom(joinToken);
    }

    return () => {
      intentionalCloseRef.current = true;
      if (wsReconnectTimerRef.current) {
        clearTimeout(wsReconnectTimerRef.current);
        wsReconnectTimerRef.current = null;
      }
      if (telemetryIntervalRef.current) {
        clearInterval(telemetryIntervalRef.current);
        telemetryIntervalRef.current = null;
      }
      if (broadcastTimerRef.current) {
        clearInterval(broadcastTimerRef.current);
        broadcastTimerRef.current = null;
      }
      closeWebSocketCleanly(websocketRef.current);
      websocketRef.current = null;
      cleanupAllPeerConnections(peerConnectionsRef.current);
      knownPeersRef.current.clear();
      stopWebcamStream();
      stopLiveBroadcast();
    };
  }, [joinToken, user]);

  // Teacher Auto-Start Webcam Broadcast Effect
  useEffect(() => {
    if (isTeacher && classId && !isBroadcasting && !cameraError) {
      startLiveBroadcast('webcam');
    }
  }, [isTeacher, classId]);

  // Synchronize main stage video stream whenever isBroadcasting or streamMode changes
  useEffect(() => {
    if (isBroadcasting && mainStreamRef.current && mainVideoRef.current) {
      if (mainVideoRef.current.srcObject !== mainStreamRef.current) {
        mainVideoRef.current.srcObject = mainStreamRef.current;
      }
      mainVideoRef.current.play().catch((e) => console.warn('Main video play error:', e));
    }
  }, [isBroadcasting, streamMode]);

  useEffect(() => {
    if (!isTeacher && cameraActive) {
      startWebcamStream();
    } else {
      stopWebcamStream();
    }
  }, [cameraActive, isTeacher]);

  const startWebcamStream = async () => {
    setCameraError(null);
    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new DOMException('Camera API unavailable in this browser.', 'NotSupportedError');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      mediaStreamRef.current = stream;
      if (pipVideoRef.current) {
        pipVideoRef.current.srcObject = stream;
      }
    } catch (err: any) {
      console.warn('Webcam stream access disabled or unavailable:', err);
      stopWebcamStream();
      setCameraActive(false);
      const errName = err?.name || '';
      if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setCameraError('Camera permission was denied. Allow camera access in your browser settings to enable webcam telemetry.');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError('No camera device was found. Webcam telemetry is unavailable.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError('Camera is currently in use by another application.');
      } else {
        setCameraError('Unable to access camera. Webcam telemetry is unavailable.');
      }
    }
  };

  const stopWebcamStream = () => {
    stopMediaStreamCleanly(mediaStreamRef.current);
    mediaStreamRef.current = null;
    if (pipVideoRef.current) {
      pipVideoRef.current.srcObject = null;
    }
  };

  const toggleCamera = () => {
    const nextState = !cameraActive;
    setCameraActive(nextState);

    if (mainStreamRef.current) {
      mainStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = nextState;
      });
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = nextState;
      });
    }
  };

  const toggleMic = () => {
    const nextState = !micActive;
    setMicActive(nextState);

    if (mainStreamRef.current) {
      mainStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = nextState;
      });
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = nextState;
      });
    }
  };

  const handleExportCSV = () => {
    if (!reportData && !analytics) return;
    const rep = reportData || {};
    const fmtPct = (v: number | null | undefined) => (v != null ? `${v}%` : 'No telemetry');
    const attPct = rep.average_attendance_pct != null ? `${rep.average_attendance_pct}%` : 'N/A';
    const engVal = rep.average_engagement ?? analytics?.avg_engagement;
    const confVal = rep.average_confusion ?? analytics?.avg_confusion;
    let csv = "data:text/csv;charset=utf-8,";
    csv += "Edu-Flow Live Class Student Interest & Telemetry Report\n";
    csv += `Class ID,${classId || ''}\n`;
    csv += `Class Title,${classTitle}\n`;
    csv += `Instructor,${teacherName}\n`;
    csv += `Attendance %,${attPct}\n`;
    csv += `Average Engagement / Interest %,${fmtPct(engVal)}\n`;
    csv += `Average Confusion %,${fmtPct(confVal)}\n\n`;

    csv += "Student ID,Student Name,Email,Interest Score %,State\n";
    const cards = analytics?.student_cards || [];
    cards.forEach((st: any) => {
      csv += `${st.student_id},"${st.name}","${st.email}",${fmtPct(st.engagement_score)},${st.state}\n`;
    });

    const encodedUri = encodeURI(csv);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `LiveClass_${classId || 'Report'}_Interest_Analytics.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const initClassroom = async (tokenStr: string) => {
    setSessionLoading(true);
    setSessionError(null);
    try {
      const token = getStoredToken();
      if (!token) {
        setSessionError('Authentication required to enter the live classroom.');
        return;
      }
      const res = await fetch(buildApiUrl('/api/v1/live-classes/validate-join'), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ token_or_code: tokenStr })
      });

      const data = await res.json();
      if (res.ok && data.valid) {
        setClassId(data.class_id);
        setClassTitle(data.title);
        setTeacherName(data.teacher_name);
        setClassMode(data.mode === 'zoom' ? 'zoom' : 'webrtc');
        setZoomJoinUrl(data.zoom_join_url || null);
        setZoomMeetingId(data.zoom_meeting_id || null);
        if (data.class_code) setClassCode(data.class_code);

        // Register Student Attendance session
        if (user?.role === 'student') {
          fetch(buildApiUrl(`/api/v1/live-classes/${data.class_id}/join`), {
            method: 'POST',
            headers: { Authorization: `Bearer ${token}` }
          }).catch((e) => console.warn('Attendance registration error:', e));
        }

        if (data.active_quiz) {
          setActiveQuiz(data.active_quiz);
          if (user?.role === 'student') {
            setShowQuizPopUpBanner(true);
          }
        }

        // Fetch class details
        fetchClassDetails(data.class_id);

        // Connect WebSocket Signaling Hub
        connectWebSocket(data.join_token);

        // Fetch initial analytics if teacher and default tab to analytics
        if (user?.role === 'teacher' || user?.role === 'admin') {
          setActiveTab('analytics');
          fetchAnalytics(data.class_id);
        }

        // Start periodic telemetry / analytics loop (every 3 seconds)
        if (telemetryIntervalRef.current) clearInterval(telemetryIntervalRef.current);
        telemetryIntervalRef.current = setInterval(() => {
          if (user?.role === 'student') {
            sendTelemetrySample(data.class_id);
          }
          if (user?.role === 'teacher' || user?.role === 'admin') {
            fetchAnalytics(data.class_id);
          }
        }, 3000);
      } else {
        setSessionError(data.error_message || 'This live classroom is unavailable or has already ended.');
      }
    } catch (err) {
      console.error('Error initializing live classroom:', err);
      setSessionError('Unable to connect to the live classroom server. Please check your network and retry.');
    } finally {
      setSessionLoading(false);
    }
  };

  const fetchClassDetails = async (cId: number) => {
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/live-classes/${cId}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setClassMode(data.mode === 'zoom' ? 'zoom' : 'webrtc');
        setZoomJoinUrl(data.zoom_join_url || null);
        setZoomMeetingId(data.zoom_meeting_id || null);
      }
    } catch (e) {
      console.error('Fetch class details error:', e);
    }
  };

  const getPeerCoordinatorContext = (): PeerCoordinatorContext => ({
    peers: peerConnectionsRef.current,
    localUserId: userRef.current?.id != null ? String(userRef.current.id) : null,
    isTeacher: isTeacherRef.current,
    localStream: mainStreamRef.current,
    ws: websocketRef.current,
    peerConfig: DEFAULT_RTC_CONFIG,
    onStatusChange: (status) => setWebrtcStatus(status),
    onRemoteStream: (remoteStream) => {
      if (mainVideoRef.current) {
        mainVideoRef.current.srcObject = remoteStream;
      }
      setIsBroadcasting(true);
    },
    onPeerFailed: (failedPeerId) => {
      console.warn('WebRTC peer connection failed for peer:', failedPeerId);
    }
  });

  const handleWebRTCSignalingMessage = async (msg: any) => {
    try {
      await handleSignalingMessage(getPeerCoordinatorContext(), msg);
    } catch (err) {
      console.warn('WebRTC signaling handling error:', err);
      setWebrtcStatus('failed');
    }
  };

  const connectWebSocket = (tokenStr: string) => {
    if (wsReconnectTimerRef.current) {
      clearTimeout(wsReconnectTimerRef.current);
      wsReconnectTimerRef.current = null;
    }
    closeWebSocketCleanly(websocketRef.current);
    websocketRef.current = null;
    cleanupAllPeerConnections(peerConnectionsRef.current);

    setWsStatus(wsReconnectAttemptsRef.current > 0 ? 'reconnecting' : 'connecting');
    const authToken = getStoredToken();
    const qs = authToken ? `?token=${encodeURIComponent(authToken)}` : '';
    const wsUrl = buildApiWsUrl(`/api/v1/live-classes/ws/${tokenStr}${qs}`);
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      wsReconnectAttemptsRef.current = 0;
      setWsStatus('connected');
    };

    ws.onerror = () => {
      if (!intentionalCloseRef.current) {
        setWsStatus('reconnecting');
      }
    };

    ws.onclose = (event) => {
      cleanupAllPeerConnections(peerConnectionsRef.current);
      if (intentionalCloseRef.current || event.code === 4003) {
        setWsStatus(event.code === 4003 ? 'ended' : 'disconnected');
        if (event.code === 4003) {
          stopWebcamStream();
          stopLiveBroadcast();
          setSessionEnded(true);
        }
        return;
      }

      const attempt = wsReconnectAttemptsRef.current;
      if (attempt < 5) {
        const delayMs = Math.min(15000, 1000 * Math.pow(2, attempt));
        wsReconnectAttemptsRef.current = attempt + 1;
        setWsStatus('reconnecting');
        wsReconnectTimerRef.current = setTimeout(() => {
          connectWebSocket(tokenStr);
        }, delayMs);
      } else {
        setWsStatus('disconnected');
        setWebrtcStatus('disconnected');
      }
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'CHAT_MESSAGE') {
          setMessages((prev) => [...prev, msg.payload]);
        } else if (msg.type === 'QUIZ_LAUNCHED') {
          setActiveQuiz(msg.payload);
          setSelectedAnswers([]);
          setQuizSubmitted(false);
          setQuizResult(null);
          setActiveTab('quiz');
          if (!isTeacherRef.current) {
            setShowQuizPopUpBanner(true);
          }
        } else if (msg.type === 'STREAM_STATE') {
          if (msg.payload.broadcasting) {
            setIsBroadcasting(true);
            if (msg.payload.streamMode) setStreamMode(msg.payload.streamMode);
          } else {
            setIsBroadcasting(false);
            if (!isTeacherRef.current) {
              cleanupAllPeerConnections(peerConnectionsRef.current);
              if (mainVideoRef.current) mainVideoRef.current.srcObject = null;
              setWebrtcStatus('idle');
            }
          }
        } else if (msg.type === 'OFFER' || msg.type === 'ANSWER' || msg.type === 'ICE_CANDIDATE') {
          handleWebRTCSignalingMessage(msg);
        } else if (msg.type === 'RAISE_HAND') {
          if (msg.payload.raised) {
            setRaisedHandsList((prev) => Array.from(new Set([...prev, msg.payload.sender])));
          } else {
            setRaisedHandsList((prev) => prev.filter((name) => name !== msg.payload.sender));
          }
        } else if (msg.type === 'REACTION') {
          const rx = msg.payload;
          setRecentReactions((prev) => [...prev.slice(-4), rx]);
          setTimeout(() => {
            setRecentReactions((prev) => prev.filter((r) => r.id !== rx.id));
          }, 3500);
        } else if (msg.type === 'PARTICIPANT_JOINED') {
          const peerId = extractPeerUserId(msg);
          const localId = userRef.current?.id != null ? String(userRef.current.id) : null;
          if (peerId && peerId !== localId) {
            knownPeersRef.current.add(peerId);
            if (isTeacherRef.current && isBroadcastingRef.current && mainStreamRef.current) {
              createAndSendOfferToPeer(getPeerCoordinatorContext(), peerId).catch((err) => {
                console.warn('Late joiner WebRTC offer error:', err);
              });
              if (websocketRef.current?.readyState === WebSocket.OPEN) {
                websocketRef.current.send(JSON.stringify({
                  type: 'STREAM_STATE',
                  payload: {
                    broadcasting: true,
                    streamMode: streamModeRef.current,
                    teacherName: userRef.current?.full_name || teacherNameRef.current
                  }
                }));
              }
            }
          }
          if (classIdRef.current && isTeacherRef.current) {
            fetchAnalytics(classIdRef.current);
          }
        } else if (msg.type === 'PARTICIPANT_LEAVE') {
          const peerId = extractPeerUserId(msg);
          if (peerId) {
            knownPeersRef.current.delete(peerId);
            cleanupPeerConnection(peerConnectionsRef.current, peerId);
          }
          if (classIdRef.current && isTeacherRef.current) {
            fetchAnalytics(classIdRef.current);
          }
        } else if (msg.type === 'CLASS_ENDED') {
          intentionalCloseRef.current = true;
          setWsStatus('ended');
          if (!isTeacherRef.current) {
            setIsBroadcasting(false);
            stopWebcamStream();
            if (telemetryIntervalRef.current) {
              clearInterval(telemetryIntervalRef.current);
              telemetryIntervalRef.current = null;
            }
            closeWebSocketCleanly(websocketRef.current);
            websocketRef.current = null;
            cleanupAllPeerConnections(peerConnectionsRef.current);
            if (mainVideoRef.current) mainVideoRef.current.srcObject = null;
            if (pipVideoRef.current) pipVideoRef.current.srcObject = null;
            setWebrtcStatus('disconnected');
            setSessionEnded(true);
          }
        }
      } catch (e) {
        console.warn('WS message error:', e);
      }
    };

    websocketRef.current = ws;
  };

  const startLiveBroadcast = async (mode: 'webcam' | 'screen' = 'webcam') => {
    setCameraError(null);
    try {
      let stream: MediaStream;
      if (mode === 'screen') {
        stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      } else {
        stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
      }

      stopMediaStreamCleanly(mainStreamRef.current);
      cleanupAllPeerConnections(peerConnectionsRef.current);

      mainStreamRef.current = stream;
      stream.getVideoTracks().forEach((t) => (t.enabled = cameraActive));
      stream.getAudioTracks().forEach((t) => (t.enabled = micActive));

      setStreamMode(mode);
      streamModeRef.current = mode;
      setIsBroadcasting(true);
      isBroadcastingRef.current = true;

      setTimeout(() => {
        if (mainVideoRef.current && mainStreamRef.current) {
          mainVideoRef.current.srcObject = mainStreamRef.current;
          mainVideoRef.current.play().catch((e) => console.warn('Main video play error:', e));
        }
      }, 50);

      // WebRTC Multi-Peer Connection Setup for Teacher Stream
      try {
        const ctx = getPeerCoordinatorContext();
        const peerIds = Array.from(knownPeersRef.current);
        if (peerIds.length > 0) {
          await Promise.all(peerIds.map((peerId) => createAndSendOfferToPeer(ctx, peerId)));
        } else {
          setWebrtcStatus('idle');
        }
      } catch (webrtcErr) {
        console.warn('WebRTC peer connection setup error:', webrtcErr);
        setWebrtcStatus('failed');
      }

      if (broadcastTimerRef.current) clearInterval(broadcastTimerRef.current);
      setBroadcastDuration(0);
      broadcastTimerRef.current = setInterval(() => {
        setBroadcastDuration((prev) => prev + 1);
      }, 1000);

      if (classId) {
        const token = getStoredToken();
        await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/start`), {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        }).catch((e) => console.warn('Backend start status update error:', e));
      }

      if (websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN) {
        websocketRef.current.send(JSON.stringify({
          type: 'STREAM_STATE',
          payload: { broadcasting: true, streamMode: mode, teacherName: user?.full_name || teacherName }
        }));
      }

      stream.getTracks().forEach((track) => {
        track.onended = () => {
          stopLiveBroadcast();
        };
      });
    } catch (err: any) {
      console.error('Error starting live broadcast:', err);
      const errName = err?.name || '';
      if (mode === 'screen' && (errName === 'NotAllowedError' || errName === 'AbortError')) {
        setCameraError('Screen sharing was cancelled or denied. You can retry screen share or start webcam broadcast.');
      } else if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
        setCameraError('Camera/microphone permission was denied. Grant permission in your browser settings and click Enable Camera.');
      } else if (errName === 'NotFoundError' || errName === 'DevicesNotFoundError') {
        setCameraError('No camera or microphone device found. Connect a device or use Screen Share instead.');
      } else if (errName === 'NotReadableError' || errName === 'TrackStartError') {
        setCameraError('Camera or microphone is already in use by another application.');
      } else {
        setCameraError('Unable to access camera/microphone for broadcasting.');
      }
    }
  };

  const stopLiveBroadcast = () => {
    if (broadcastTimerRef.current) {
      clearInterval(broadcastTimerRef.current);
      broadcastTimerRef.current = null;
    }
    cleanupAllPeerConnections(peerConnectionsRef.current);
    stopMediaStreamCleanly(mainStreamRef.current);
    mainStreamRef.current = null;
    if (mainVideoRef.current) {
      mainVideoRef.current.srcObject = null;
    }
    setIsBroadcasting(false);
    isBroadcastingRef.current = false;
    setWebrtcStatus('idle');

    if (websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN) {
      websocketRef.current.send(JSON.stringify({
        type: 'STREAM_STATE',
        payload: { broadcasting: false }
      }));
    }
  };

  const handleRaiseHand = () => {
    const nextState = !studentHandRaised;
    setStudentHandRaised(nextState);
    if (websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN) {
      websocketRef.current.send(JSON.stringify({
        type: 'RAISE_HAND',
        payload: { sender: user?.full_name || 'Student', raised: nextState }
      }));
    }
  };

  const handleSendReaction = (emoji: string) => {
    const rx = { id: Math.random().toString(), emoji, sender: user?.full_name || 'Participant' };
    setRecentReactions((prev) => [...prev.slice(-4), rx]);
    setTimeout(() => {
      setRecentReactions((prev) => prev.filter((r) => r.id !== rx.id));
    }, 3500);

    if (websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN) {
      websocketRef.current.send(JSON.stringify({
        type: 'REACTION',
        payload: rx
      }));
    }
  };

  const formatDuration = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const fetchAnalytics = async (cId: number) => {
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/live-classes/${cId}/analytics`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setAnalytics(data);
        if (Array.isArray(data?.student_cards)) {
          data.student_cards.forEach((card: any) => {
            if (card?.student_id != null && card?.connection_status === 'CONNECTED') {
              knownPeersRef.current.add(String(card.student_id));
            }
          });
        }
      }
    } catch (e) {
      console.error('Fetch analytics error:', e);
    }
  };

  const fetchStudentIndividualReport = async (studentId: number) => {
    if (!classId) return;
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/student-report/${studentId}`), {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setSelectedStudentReport(data);
        setShowStudentReportModal(true);
      }
    } catch (e) {
      console.error('Fetch student individual report error:', e);
    }
  };

  const sendTelemetrySample = async (cId: number) => {
    try {
      const snap = affectiveSnapshotRef.current;
      const payload = buildTelemetryPayload(cId, snap.cameraActive, snap.visionStatus, snap.metrics);
      if (!payload) {
        // Omit telemetry when AffectiveContext vision data is unavailable or insufficient
        return;
      }

      const token = getStoredToken();
      await fetch(buildApiUrl(`/api/v1/live-classes/${cId}/telemetry`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
    } catch (e) {
      console.warn('Telemetry transmission error:', e);
    }
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputMessage.trim()) return;

    const newMsg = {
      sender: user?.full_name || 'Participant',
      text: inputMessage,
      time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    };

    if (websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN) {
      websocketRef.current.send(JSON.stringify({ type: 'CHAT_MESSAGE', payload: newMsg }));
    } else {
      setMessages((prev) => [...prev, newMsg]);
    }

    setInputMessage('');
  };

  const handleAskAssistant = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assistantQuery.trim() || !classId) return;
    setAssistantLoading(true);
    setAssistantResponse(null);

    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/ask-ai`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ class_id: classId, question: assistantQuery })
      });

      if (res.ok) {
        const data = await res.json();
        setAssistantResponse(data.answer);
      }
    } catch (e) {
      setAssistantResponse('Unable to reach AI Assistant.');
    } finally {
      setAssistantLoading(false);
    }
  };

  const handleLaunchQuizClick = () => {
    setQuizTopicInput(classTitle || 'Neural Networks & Affective AI');
    setShowLaunchQuizModal(true);
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setQuizFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const text = event.target?.result as string;
      if (text) {
        setQuizNotesText(text);
      }
    };
    reader.readAsText(file);
  };

  const handleGenerateAndLaunchQuiz = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classId) return;
    setIsGeneratingQuiz(true);

    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/quiz/launch`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          class_id: classId,
          topic: quizTopicInput || classTitle || 'General Knowledge',
          difficulty: quizDifficulty,
          num_questions: quizNumQuestions,
          notes_text: quizNotesText
        })
      });

      if (res.ok) {
        const data = await res.json();
        setActiveQuiz(data);
        setSelectedAnswers([]);
        setQuizSubmitted(false);
        setQuizResult(null);
        setShowLaunchQuizModal(false);
        setActiveTab('quiz');
        setCopyNotification('✨ AI Quiz Generated & Broadcasted to All Students!');
        setTimeout(() => setCopyNotification(null), 4000);
      } else {
        alert('Failed to generate AI quiz. Please check topic or inputs and try again.');
      }
    } catch (err) {
      console.error('Quiz generation error:', err);
      alert('Error connecting to AI quiz generator service.');
    } finally {
      setIsGeneratingQuiz(false);
    }
  };

  const handleSubmitQuiz = async () => {
    if (!classId || !activeQuiz) return;
    try {
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/quiz/submit`), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          class_id: classId,
          quiz_id: activeQuiz.quiz_id,
          answers: selectedAnswers
        })
      });

      if (res.ok) {
        const data = await res.json();
        setQuizSubmitted(true);
        setQuizResult(data);
      }
    } catch (e) {
      console.error('Submit quiz error:', e);
    }
  };

  const handleEndClass = async () => {
    if (!classId) return;
    try {
      intentionalCloseRef.current = true;
      const token = getStoredToken();
      const res = await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/end`), {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` }
      });

      if (res.ok) {
        setWsStatus('ended');
        stopLiveBroadcast();
        if (telemetryIntervalRef.current) clearInterval(telemetryIntervalRef.current);

        const reportRes = await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/report`), {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (reportRes.ok) {
          const report = await reportRes.json();
          setReportData(report);
          setShowReportModal(true);
        }
      }
    } catch (e) {
      console.error('End class error:', e);
    }
  };

  const handleConfirmLeave = async () => {
    setShowLeaveModal(false);
    intentionalCloseRef.current = true;
    try {
      if (classId) {
        const token = getStoredToken();
        await fetch(buildApiUrl(`/api/v1/live-classes/${classId}/leave`), {
          method: 'POST',
          headers: { Authorization: `Bearer ${token}` }
        }).catch((e) => console.warn('Leave session error:', e));
      }

      if (websocketRef.current && websocketRef.current.readyState === WebSocket.OPEN) {
        websocketRef.current.send(JSON.stringify({
          type: 'PARTICIPANT_LEAVE',
          payload: { user_id: user?.id != null ? String(user.id) : undefined, student_id: user?.id, name: user?.full_name }
        }));
      }
      closeWebSocketCleanly(websocketRef.current);
      websocketRef.current = null;

      if (wsReconnectTimerRef.current) {
        clearTimeout(wsReconnectTimerRef.current);
        wsReconnectTimerRef.current = null;
      }
      if (telemetryIntervalRef.current) {
        clearInterval(telemetryIntervalRef.current);
        telemetryIntervalRef.current = null;
      }
      cleanupAllPeerConnections(peerConnectionsRef.current);
      knownPeersRef.current.clear();

      stopWebcamStream();
      stopLiveBroadcast();

      if (mainVideoRef.current) mainVideoRef.current.srcObject = null;
      if (pipVideoRef.current) pipVideoRef.current.srcObject = null;

      navigate('/dashboard');
    } catch (err) {
      console.error('Error leaving class:', err);
      navigate('/dashboard');
    }
  };

  const handleCopyCode = () => {
    if (!classCode) return;
    navigator.clipboard.writeText(classCode);
    setCopyNotification('Class Code Copied!');
    setTimeout(() => setCopyNotification(null), 3000);
  };

  const handleCopyLink = () => {
    const link = `${window.location.origin}/live/${joinToken}`;
    navigator.clipboard.writeText(link);
    setCopyNotification('Shareable Join Link Copied!');
    setTimeout(() => setCopyNotification(null), 3000);
  };

  if (sessionLoading) {
    return (
      <div className="max-w-4xl mx-auto py-16">
        <StatePanel
          variant="loading"
          title="Connecting to live classroom"
          message="Verifying session access, signaling hub, and media devices..."
        />
      </div>
    );
  }

  if (sessionError) {
    return (
      <div className="max-w-xl mx-auto py-16">
        <StatePanel
          variant="error"
          title="Live Classroom Unavailable"
          message={sessionError}
          actionLabel="Back to Live Classes"
          onAction={() => navigate('/live')}
        />
      </div>
    );
  }

  if (sessionEnded) {
    return (
      <div className="max-w-xl mx-auto py-16">
        <StatePanel
          variant="empty"
          title="Live Class Ended"
          message="The instructor has ended this live session. Your attendance has been recorded."
          actionLabel="Return to Live Classes"
          onAction={() => navigate('/live')}
        />
      </div>
    );
  }

  return (
    <div className="h-[calc(100vh-5rem)] flex flex-col bg-[#F4EBDD] dark:bg-[#121413] text-[#1D2421] dark:text-[#F4EBDD] rounded-3xl overflow-hidden border border-[#D5C5AE] dark:border-[#2C312E] shadow-sm relative">
      {copyNotification && (
        <div className="animate-modal-enter absolute top-16 left-1/2 transform -translate-x-1/2 z-50 px-4 py-2 rounded-full bg-[#253B35] dark:bg-[#E76F45] text-white text-xs font-bold font-mono shadow-lg flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4" />
          <span>{copyNotification}</span>
        </div>
      )}

      {/* STUDENT LIVE QUIZ POP-UP BANNER */}
      {showQuizPopUpBanner && activeQuiz && (
        <div className="animate-modal-enter absolute top-16 left-1/2 transform -translate-x-1/2 z-50 bg-[#FAF6EE]/95 dark:bg-[#1C1F1D]/95 border border-[#D5C5AE] dark:border-[#2C312E] rounded-2xl p-4 shadow-xl flex items-center gap-4 max-w-md w-full backdrop-blur-md">
          <div className="w-10 h-10 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] flex items-center justify-center shrink-0">
            <Sparkles className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
          </div>
          <div className="flex-1 min-w-0">
            <h4 className="text-xs font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-1.5">
              <span>New AI Quiz Launched</span>
            </h4>
            <p className="text-[11px] text-[#5C6660] dark:text-[#E5DCCD] truncate font-semibold">{activeQuiz.topic}</p>
          </div>
          <button
            onClick={() => {
              setShowQuizPopUpBanner(false);
              setActiveTab('quiz');
            }}
            className="interactive-btn px-3 py-1.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs shadow-sm shrink-0 cursor-pointer"
          >
            Take Quiz Now
          </button>
        </div>
      )}

      {/* Top Classroom Bar */}
      <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] border-b border-[#E2D5C1] dark:border-[#2C312E] px-5 sm:px-6 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3.5">
          <button
            onClick={() => navigate('/live')}
            aria-label="Back to live classes"
            className="interactive-btn p-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#5C6660] dark:text-[#E5DCCD] text-xs font-semibold transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>

          <div>
            <h1 className="font-display text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex flex-wrap items-center gap-2">
              <span className={`w-2.5 h-2.5 rounded-full ${isBroadcasting ? 'bg-rose-500 animate-pulse motion-reduce:animate-none' : 'bg-emerald-500'}`} />
              <span>{classTitle}</span>
              <span className={`px-2.5 py-0.5 rounded-full border text-[10px] font-mono font-bold uppercase tracking-wide ${
                isBroadcasting
                  ? 'bg-rose-500/12 text-rose-600 dark:text-rose-400 border-rose-500/30'
                  : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#253B35] dark:text-[#E6A65D] border-[#D5C5AE] dark:border-[#2C312E]'
              }`}>
                {isBroadcasting ? `LIVE STREAM (${streamMode.toUpperCase()})` : 'READY TO STREAM'}
              </span>
            </h1>
            <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">
              Instructor: <span className="font-semibold text-[#1D2421] dark:text-[#E5DCCD]">{teacherName}</span>
            </p>
          </div>
        </div>

        {/* Action Controls & Invite Codes */}
        <div className="flex items-center gap-2 flex-wrap">
          <span
            className={`px-2.5 py-1 rounded-full text-[10px] font-mono font-bold border ${
              wsStatus === 'connected'
                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 border-emerald-500/25'
                : wsStatus === 'reconnecting' || wsStatus === 'connecting'
                ? 'bg-[#D9A441]/15 text-[#9A6B16] dark:text-[#E6A65D] border-[#D9A441]/35'
                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
            }`}
          >
            {wsStatus === 'connected'
              ? `${classMode === 'zoom' ? 'ZOOM' : 'WEBRTC'} • WS LIVE`
              : wsStatus === 'reconnecting'
              ? 'WS RECONNECTING...'
              : wsStatus === 'connecting'
              ? 'WS CONNECTING...'
              : 'WS DISCONNECTED'}
          </span>
          {(wsStatus === 'disconnected') && joinToken && (
            <button
              onClick={() => {
                wsReconnectAttemptsRef.current = 0;
                connectWebSocket(joinToken);
              }}
              className="px-2.5 py-1 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-[10px] font-bold flex items-center gap-1 transition-colors"
            >
              <RefreshCw className="w-3 h-3" />
              <span>Reconnect</span>
            </button>
          )}
          {classMode === 'zoom' && zoomJoinUrl && (
            <a
              href={zoomJoinUrl}
              target="_blank"
              rel="noreferrer"
              className="px-2.5 py-1 rounded-xl bg-[#E76F45]/10 hover:bg-[#E76F45]/20 border border-[#E76F45]/30 text-[#C84E26] dark:text-[#E6A65D] text-xs font-mono font-bold flex items-center gap-1.5 transition-colors"
            >
              <ExternalLink className="w-3 h-3" />
              <span>Open Zoom{zoomMeetingId ? ` (${zoomMeetingId})` : ''}</span>
            </a>
          )}
          {classCode && (
            <button
              onClick={handleCopyCode}
              className="px-2.5 py-1 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#E76F45] dark:text-[#E6A65D] text-xs font-mono font-bold flex items-center gap-1.5 transition-colors"
              title="Click to Copy Class Code"
            >
              <span>CODE: {classCode}</span>
              <FileText className="w-3 h-3 text-[#E76F45] dark:text-[#E6A65D]" />
            </button>
          )}

          <button
            onClick={handleCopyLink}
            className="px-2.5 py-1 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#253B35] dark:text-emerald-400 text-xs font-mono font-bold flex items-center gap-1.5 transition-colors"
            title="Click to Copy Shareable Join Link"
          >
            <ExternalLink className="w-3 h-3 text-[#253B35] dark:text-emerald-400" />
            <span>COPY JOIN LINK</span>
          </button>

          {raisedHandsList.length > 0 && isTeacher && (
            <div className="px-3 py-1 rounded-full bg-[#D9A441]/15 border border-[#D9A441]/35 text-[#9A6B16] dark:text-[#E6A65D] text-xs font-bold flex items-center gap-1.5">
              <span>✋ {raisedHandsList.length} Hand{raisedHandsList.length > 1 ? 's' : ''} Raised</span>
            </div>
          )}

          <button
            onClick={() => { if (isTeacher) setActiveTab('analytics'); }}
            className="flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-xs font-semibold text-[#1D2421] dark:text-[#E5DCCD] transition-colors cursor-pointer"
            title="Click to view Student Roster & Details"
          >
            <Users className="w-3.5 h-3.5 text-[#E76F45] dark:text-[#E6A65D]" />
            <span className="tabular-nums">{analytics?.student_cards ? analytics.student_cards.length : 0} Present</span>
          </button>

          {isTeacher && (
            <>
              <button
                onClick={handleLaunchQuizClick}
                className="interactive-btn px-3.5 py-1.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold flex items-center gap-1.5 shadow-sm transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Launch Quiz</span>
              </button>

              <button
                onClick={handleEndClass}
                className="interactive-btn px-4 py-1.5 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 transition-colors"
              >
                <StopCircle className="w-3.5 h-3.5" />
                <span>End Class</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main Grid Body */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-3 overflow-hidden">
        {/* Left Side — Live Video Broadcast Viewport & Controls */}
        <div className="lg:col-span-2 p-4 sm:p-6 flex flex-col justify-between space-y-4 bg-[#F4EBDD] dark:bg-[#121413] overflow-y-auto">
          {cameraError && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs flex items-center justify-between gap-2 shadow-sm">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-500 dark:text-rose-400 shrink-0" />
                <span>{cameraError}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => {
                    if (isTeacher) {
                      startLiveBroadcast('webcam');
                    } else {
                      setCameraError(null);
                      setCameraActive(true);
                    }
                  }}
                  className="px-3 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-rose-700 dark:text-rose-300 font-bold text-[11px] transition-colors"
                >
                  {isTeacher ? 'Enable Camera' : 'Retry Camera'}
                </button>
                <button
                  onClick={() => setCameraError(null)}
                  className="p-1 rounded-lg hover:bg-rose-500/20 text-rose-600 dark:text-rose-400"
                  aria-label="Dismiss camera error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* Main Video Viewport (LARGE MAIN STAGE) */}
          <div className="relative rounded-2xl bg-[#181B19] border border-[#2C312E] overflow-hidden shadow-lg flex-1 min-h-[420px] aspect-video w-full flex items-center justify-center">
            {isBroadcasting ? (
              <div className="relative w-full h-full bg-[#121413] flex items-center justify-center overflow-hidden">
                <video
                  ref={mainVideoRef}
                  autoPlay
                  playsInline
                  muted={isTeacher}
                  className="w-full h-full object-cover rounded-2xl bg-[#121413]"
                />

                {/* HUD Top Bar Overlay */}
                <div className="absolute top-4 left-4 right-4 flex items-center justify-between pointer-events-none z-10">
                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-rose-600/90 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg backdrop-blur-md">
                      <span className="w-2 h-2 rounded-full bg-white animate-pulse motion-reduce:animate-none" />
                      <span>LIVE BROADCAST</span>
                    </span>
                    <span className="px-3 py-1 rounded-full bg-[#121413]/85 border border-[#2C312E] text-[#E6A65D] text-xs font-mono font-bold tabular-nums backdrop-blur-md">
                      {formatDuration(broadcastDuration)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span className="px-3 py-1 rounded-full bg-[#121413]/85 border border-[#2C312E] text-emerald-400 text-xs font-mono font-bold backdrop-blur-md">
                      1080p 60FPS • WebRTC Stream
                    </span>
                  </div>
                </div>

                {/* Floating Emoji Reactions Layer */}
                <div className="absolute inset-x-8 bottom-16 flex justify-end gap-3 pointer-events-none z-20">
                  {recentReactions.map((rx) => (
                    <div
                      key={rx.id}
                      className="animate-modal-enter px-3 py-1.5 rounded-2xl bg-[#1C1F1D]/90 border border-[#E6A65D]/40 text-xl font-bold shadow-2xl flex items-center gap-2 backdrop-blur-md text-white"
                    >
                      <span>{rx.emoji}</span>
                      <span className="text-[10px] text-[#F4EBDD]/85 font-mono">{rx.sender}</span>
                    </div>
                  ))}
                </div>

                {/* Teacher Stream Mode Badge */}
                <div className="absolute bottom-4 left-4 px-3 py-1.5 rounded-xl bg-[#121413]/85 border border-[#2C312E] text-xs font-mono text-[#F4EBDD]/90 pointer-events-none backdrop-blur-md">
                  Presenter: <span className="text-[#E6A65D] font-bold">{teacherName}</span> ({streamMode === 'screen' ? 'Screen Sharing' : 'Webcam Feed'})
                </div>
              </div>
            ) : isTeacher ? (
              /* Teacher Launchpad View */
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center space-y-6 bg-gradient-to-b from-[#1C1F1D] via-[#181B19] to-[#121413]">
                <div className="relative">
                  <div className="w-24 h-24 rounded-3xl bg-[#E76F45]/12 border border-[#E76F45]/30 flex items-center justify-center text-[#E6A65D] shadow-2xl shadow-[#E76F45]/10">
                    <Video className="w-12 h-12" />
                  </div>
                  <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-emerald-400 border-2 border-[#1C1F1D] animate-pulse motion-reduce:animate-none" />
                </div>

                <div className="space-y-2 max-w-lg">
                  <h3 className="font-display text-2xl font-extrabold text-[#F4EBDD] tracking-tight">
                    Start Live Classroom Broadcast
                  </h3>
                  <p className="text-xs text-[#A39B8E] leading-relaxed">
                    Initiate live video streaming or share your screen directly to all enrolled students. Edu-Flow tracks engagement, confusion hotspots, and affective state in real-time.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-4 pt-2">
                  <button
                    onClick={() => startLiveBroadcast('webcam')}
                    className="interactive-btn px-6 py-3 rounded-xl bg-[#E76F45] hover:bg-[#D45E34] text-white font-bold text-xs shadow-lg flex items-center gap-2 transition-colors"
                  >
                    <Camera className="w-4 h-4" />
                    <span>Start Camera Broadcast</span>
                  </button>

                  <button
                    onClick={() => startLiveBroadcast('screen')}
                    className="interactive-btn px-6 py-3 rounded-xl bg-[#242825] hover:bg-[#2C312E] text-[#F4EBDD] border border-[#3B423E] font-bold text-xs shadow-xl flex items-center gap-2 transition-colors"
                  >
                    <Monitor className="w-4 h-4 text-[#E6A65D]" />
                    <span>Share Screen &amp; Stream</span>
                  </button>
                </div>
              </div>
            ) : (
              /* Student Waiting View */
              <div className="w-full h-full flex flex-col items-center justify-center p-8 text-center space-y-6 bg-gradient-to-b from-[#1C1F1D] to-[#121413]">
                <div className="w-20 h-20 rounded-full bg-[#242825] border border-[#3B423E] flex items-center justify-center text-[#E6A65D] shadow-2xl relative">
                  <RefreshCw className="w-8 h-8 animate-spin motion-reduce:animate-none text-[#E6A65D]" />
                </div>

                <div className="space-y-2 max-w-lg">
                  <h3 className="font-display text-xl font-bold text-[#F4EBDD]">Waiting for Instructor Stream</h3>
                  <p className="text-xs text-[#A39B8E] leading-relaxed">
                    Instructor <span className="text-[#F4EBDD] font-semibold">{teacherName}</span> is preparing the live lecture. The video stream will start automatically on your screen once broadcasting starts.
                  </p>
                </div>

                {/* Student Pre-Stream Interactions */}
                <div className="pt-4 flex flex-col items-center gap-3">
                  <div className="flex items-center gap-2">
                    {['👍', '👏', '❓', '💡'].map((emoji) => (
                      <button
                        key={emoji}
                        onClick={() => handleSendReaction(emoji)}
                        className="w-10 h-10 rounded-xl bg-[#242825] hover:bg-[#2C312E] border border-[#3B423E] text-lg flex items-center justify-center transition-transform hover:scale-105 active:scale-95 motion-reduce:transform-none"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>

                  <button
                    onClick={handleRaiseHand}
                    className={`px-5 py-2 rounded-xl border text-xs font-bold transition-colors flex items-center gap-2 ${
                      studentHandRaised
                        ? 'bg-[#D9A441]/20 text-[#E6A65D] border-[#D9A441]/40 shadow-lg'
                        : 'bg-[#242825] hover:bg-[#2C312E] text-[#F4EBDD]/90 border-[#3B423E]'
                    }`}
                  >
                    <span>✋</span>
                    <span>{studentHandRaised ? 'Hand Raised!' : 'Raise Hand'}</span>
                  </button>
                </div>
              </div>
            )}

            {/* PIP Self Camera Interest Telemetry Preview (STUDENT ONLY) */}
            {!isTeacher && (() => {
              const hasVisionTelemetry =
                cameraActive &&
                visionStatus === 'CONNECTED' &&
                affectiveMetrics.primary_state !== 'INSUFFICIENT_DATA' &&
                affectiveMetrics.attention != null;
              return (
                <div className="absolute bottom-4 right-4 w-52 aspect-video rounded-xl bg-[#121413] border border-[#3B423E] overflow-hidden shadow-2xl z-30">
                  {cameraActive ? (
                    <>
                      <video
                        ref={pipVideoRef}
                        autoPlay
                        playsInline
                        muted
                        className="w-full h-full object-cover transform -scale-x-100"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-[#121413]/90 via-transparent to-transparent flex flex-col justify-between p-2 pointer-events-none">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[9px] font-mono text-emerald-400 bg-emerald-950/80 border border-emerald-800/50 px-1.5 py-0.5 rounded font-bold">
                            AFFECTIVE VISION
                          </span>
                          <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded ${
                            hasVisionTelemetry
                              ? 'text-[#E6A65D] bg-[#242825]/90 border border-[#D9A441]/30'
                              : 'text-[#E6A65D] bg-[#1C1F1D]/90 border border-[#D9A441]/30'
                          }`}>
                            {hasVisionTelemetry ? 'TELEMETRY ACTIVE' : 'UNAVAILABLE'}
                          </span>
                        </div>

                        <div className="text-[9px] font-mono text-[#F4EBDD]/85">
                          {hasVisionTelemetry ? (
                            <>
                              Face: <span className="text-emerald-400 font-bold">{faceDetected ? 'DETECTED' : 'LOST'}</span> • State:{' '}
                              <span className="text-[#E6A65D] font-bold">{affectiveMetrics.primary_state}</span>
                            </>
                          ) : (
                            <span>
                              Telemetry: <span className="text-[#E6A65D] font-bold">UNAVAILABLE</span>
                            </span>
                          )}
                        </div>
                      </div>
                    </>
                  ) : (
                    <div className="w-full h-full bg-[#121413] flex flex-col items-center justify-center p-2 text-center space-y-1">
                      <CameraOff className="w-5 h-5 text-[#A39B8E]" />
                      <span className="text-[10px] text-[#A39B8E] font-mono">CAM OFF</span>
                      <span className="text-[9px] text-[#A39B8E]/80">Telemetry Unavailable</span>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          {/* Bottom Bar Device & Stream Controls */}
          <div className="bg-[#FAF6EE] dark:bg-[#1C1F1D] p-3 rounded-2xl border border-[#D5C5AE] dark:border-[#2C312E] flex flex-wrap items-center justify-between gap-3 shadow-sm">
            <div className="flex items-center gap-2.5 flex-wrap">
              {isTeacher && (
                isBroadcasting ? (
                  <button
                    onClick={stopLiveBroadcast}
                    className="interactive-btn px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs shadow-sm flex items-center gap-2 transition-colors"
                  >
                    <StopCircle className="w-4 h-4" />
                    <span>Stop Broadcast</span>
                  </button>
                ) : (
                  <button
                    onClick={() => startLiveBroadcast('webcam')}
                    className="interactive-btn px-4 py-2 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs shadow-sm flex items-center gap-2 transition-colors"
                  >
                    <Play className="w-4 h-4" />
                    <span>Start Broadcast</span>
                  </button>
                )
              )}

              {isTeacher && isBroadcasting && (
                <button
                  onClick={() => startLiveBroadcast(streamMode === 'screen' ? 'webcam' : 'screen')}
                  className="interactive-btn px-3.5 py-2 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] border border-[#D5C5AE] dark:border-[#3B423E] text-xs font-semibold flex items-center gap-1.5 transition-colors"
                >
                  <Monitor className="w-4 h-4" />
                  <span>Switch to {streamMode === 'screen' ? 'Webcam' : 'Screen Share'}</span>
                </button>
              )}

              <button
                onClick={toggleCamera}
                className={`interactive-btn px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  cameraActive
                    ? 'bg-[#EFE3D0] dark:bg-[#242825] border-[#D5C5AE] dark:border-[#3B423E] text-[#253B35] dark:text-emerald-400'
                    : 'bg-rose-500/12 border-rose-500/30 text-rose-600 dark:text-rose-400'
                }`}
                title={cameraActive ? 'Turn Camera OFF' : 'Turn Camera ON'}
              >
                {cameraActive ? <Camera className="w-4 h-4" /> : <CameraOff className="w-4 h-4" />}
                <span>{cameraActive ? 'Cam ON' : 'Cam OFF'}</span>
              </button>

              <button
                onClick={toggleMic}
                className={`interactive-btn px-3 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-colors ${
                  micActive
                    ? 'bg-[#EFE3D0] dark:bg-[#242825] border-[#D5C5AE] dark:border-[#3B423E] text-[#253B35] dark:text-emerald-400'
                    : 'bg-rose-500/12 border-rose-500/30 text-rose-600 dark:text-rose-400'
                }`}
                title={micActive ? 'Mute Microphone' : 'Unmute Microphone'}
              >
                {micActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                <span>{micActive ? 'Mic ON' : 'Mute'}</span>
              </button>

              {!isTeacher && (
                <>
                  <button
                    onClick={handleRaiseHand}
                    className={`interactive-btn px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors ${
                      studentHandRaised
                        ? 'bg-[#D9A441]/15 text-[#9A6B16] dark:text-[#E6A65D] border-[#D9A441]/35'
                        : 'bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] text-[#5C6660] dark:text-[#E5DCCD] border-[#D5C5AE] dark:border-[#3B423E]'
                    }`}
                  >
                    <span>✋</span>
                    <span>{studentHandRaised ? 'Hand Raised' : 'Raise Hand'}</span>
                  </button>

                  <button
                    onClick={() => setShowLeaveModal(true)}
                    className="interactive-btn px-3.5 py-2 rounded-xl bg-rose-500/12 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-500/30 text-xs font-bold flex items-center gap-1.5 transition-colors"
                  >
                    <LogOut className="w-4 h-4" />
                    <span>Leave Class</span>
                  </button>
                </>
              )}
            </div>

            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1">
                {['👍', '👏', '❓', '💡'].map((emoji) => (
                  <button
                    key={emoji}
                    onClick={() => handleSendReaction(emoji)}
                    className="p-1.5 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-sm transition-transform hover:scale-105 motion-reduce:transform-none"
                    title={`Send ${emoji} reaction`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>

              {!isTeacher && (() => {
                const hasVisionTelemetry =
                  cameraActive &&
                  visionStatus === 'CONNECTED' &&
                  affectiveMetrics.primary_state !== 'INSUFFICIENT_DATA' &&
                  affectiveMetrics.attention != null;
                return (
                  <div className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E] border-l border-[#D5C5AE] dark:border-[#2C312E] pl-3">
                    Telemetry:{' '}
                    <span className={
                      hasVisionTelemetry
                        ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                        : cameraActive
                        ? 'text-[#9A6B16] dark:text-[#E6A65D] font-bold'
                        : 'text-[#5C6660] dark:text-[#A39B8E]'
                    }>
                      {hasVisionTelemetry ? `ACTIVE (${affectiveMetrics.primary_state})` : cameraActive ? 'UNAVAILABLE' : 'OFF'}
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>
        </div>

        {/* Right Side — Interactive Panel */}
        <div className="border-l border-[#E2D5C1] dark:border-[#2C312E] bg-[#FAF6EE] dark:bg-[#1C1F1D] flex flex-col overflow-hidden">
          {/* Tabs Navigation */}
          <div className={`grid ${isTeacher ? 'grid-cols-4' : 'grid-cols-3'} border-b border-[#E2D5C1] dark:border-[#2C312E] text-xs font-bold`}>
            <button
              onClick={() => setActiveTab('chat')}
              className={`py-3.5 text-center border-b-2 transition-colors ${
                activeTab === 'chat'
                  ? 'border-[#253B35] dark:border-[#E6A65D] text-[#253B35] dark:text-[#E6A65D] bg-[#EFE3D0]/70 dark:bg-[#242825]'
                  : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]'
              }`}
            >
              Chat
            </button>
            {isTeacher && (
              <button
                onClick={() => setActiveTab('analytics')}
                className={`py-3.5 text-center border-b-2 transition-colors ${
                  activeTab === 'analytics'
                    ? 'border-[#253B35] dark:border-[#E6A65D] text-[#253B35] dark:text-[#E6A65D] bg-[#EFE3D0]/70 dark:bg-[#242825]'
                    : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]'
                }`}
              >
                Analytics
              </button>
            )}
            <button
              onClick={() => setActiveTab('assistant')}
              className={`py-3.5 text-center border-b-2 transition-colors ${
                activeTab === 'assistant'
                  ? 'border-[#253B35] dark:border-[#E6A65D] text-[#253B35] dark:text-[#E6A65D] bg-[#EFE3D0]/70 dark:bg-[#242825]'
                  : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]'
              }`}
            >
              AI Assistant
            </button>
            <button
              onClick={() => setActiveTab('quiz')}
              className={`py-3.5 text-center border-b-2 transition-colors ${
                activeTab === 'quiz'
                  ? 'border-[#253B35] dark:border-[#E6A65D] text-[#253B35] dark:text-[#E6A65D] bg-[#EFE3D0]/70 dark:bg-[#242825]'
                  : 'border-transparent text-[#5C6660] dark:text-[#A39B8E] hover:text-[#1D2421] dark:hover:text-[#F4EBDD]'
              }`}
            >
              Quiz
            </button>
          </div>

          {/* TAB 1: CHAT */}
          {activeTab === 'chat' && (
            <div className="flex-1 flex flex-col justify-between p-4 overflow-hidden">
              <div className="flex-1 overflow-y-auto space-y-3 pr-2">
                {messages.length === 0 ? (
                  <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] text-center py-8">No messages yet. Ask a question or share thoughts!</p>
                ) : (
                  messages.map((m, idx) => (
                    <div key={idx} className="p-3 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#E2D5C1] dark:border-[#2C312E] space-y-1">
                      <div className="flex justify-between items-center text-[10px]">
                        <span className="font-bold text-[#E76F45] dark:text-[#E6A65D]">{m.sender}</span>
                        <span className="font-mono text-[#5C6660] dark:text-[#A39B8E]">{m.time}</span>
                      </div>
                      <p className="text-xs text-[#1D2421] dark:text-[#F4EBDD] leading-relaxed">{m.text}</p>
                    </div>
                  ))
                )}
              </div>

              <form onSubmit={handleSendMessage} className="pt-3 border-t border-[#E2D5C1] dark:border-[#2C312E] flex gap-2">
                <input
                  type="text"
                  placeholder="Type question or message..."
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  className="flex-1 bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-3 py-2 text-xs text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] focus:outline-none focus:border-[#E76F45]"
                />
                <button type="submit" aria-label="Send message" className="interactive-btn p-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white transition-colors">
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          )}

          {/* TAB 2: REAL-TIME TEACHER ANALYTICS & INDIVIDUAL STUDENT CARDS */}
          {activeTab === 'analytics' && (
            <div className="flex-1 p-4 overflow-y-auto space-y-5">
              {(analytics?.total_participants === 0 || analytics?.avg_engagement == null) && (
                <div className="p-3 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-xs text-[#5C6660] dark:text-[#A39B8E]">
                  {analytics?.total_participants === 0
                    ? 'Waiting for students — no learners have joined this session yet.'
                    : 'No learner telemetry recorded yet.'}
                </div>
              )}
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E]">
                  <p className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold">Average Engagement</p>
                  <p className="font-display text-xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] mt-1 tabular-nums">
                    {analytics?.avg_engagement != null ? `${analytics.avg_engagement}%` : '—'}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E]">
                  <p className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold">Average Focus</p>
                  <p className="font-display text-xl font-extrabold text-[#253B35] dark:text-emerald-400 mt-1 tabular-nums">
                    {analytics?.avg_focus != null ? `${analytics.avg_focus}%` : '—'}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E]">
                  <p className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold">Average Confusion</p>
                  <p className="font-display text-xl font-extrabold text-[#9A6B16] dark:text-[#D9A441] mt-1 tabular-nums">
                    {analytics?.avg_confusion != null ? `${analytics.avg_confusion}%` : '—'}
                  </p>
                </div>
                <div className="p-3.5 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E]">
                  <p className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase font-bold">Cognitive Load</p>
                  <p className="font-display text-xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] mt-1 tabular-nums">
                    {analytics?.avg_cognitive_load != null ? `${analytics.avg_cognitive_load}%` : '—'}
                  </p>
                </div>
              </div>

              {analytics?.confusion_hotspot_detected && (
                <div className="p-3.5 rounded-xl bg-[#D9A441]/15 border border-[#D9A441]/35 text-[#9A6B16] dark:text-[#E6A65D] text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4" />
                    <span>Confusion Hotspot Alert</span>
                  </div>
                  <p className="text-[11px] opacity-90">{analytics.recommended_intervention}</p>
                </div>
              )}

              {/* Student Cards List (Click to open Individual Student Report) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider">Student Roster Analytics</h4>
                  <button
                    onClick={handleExportCSV}
                    className="px-2.5 py-1 rounded-lg bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] text-[#253B35] dark:text-[#E6A65D] border border-[#D5C5AE] dark:border-[#3B423E] text-[10px] font-mono font-bold flex items-center gap-1 transition-colors"
                    title="Export CSV Telemetry Report"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV Report</span>
                  </button>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-[#5C6660] absolute left-3 top-2.5" />
                  <input
                    type="text"
                    placeholder="Search student by name or email..."
                    value={studentSearchQuery}
                    onChange={(e) => setStudentSearchQuery(e.target.value)}
                    className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl pl-8 pr-3 py-2 text-xs text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] focus:outline-none focus:border-[#E76F45]"
                  />
                </div>

                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {analytics?.student_cards && analytics.student_cards.length > 0 ? (
                    analytics.student_cards
                      .filter((st) =>
                        st.name.toLowerCase().includes(studentSearchQuery.toLowerCase()) ||
                        st.email.toLowerCase().includes(studentSearchQuery.toLowerCase())
                      )
                      .map((st) => (
                        <div
                          key={st.student_id}
                          onClick={() => fetchStudentIndividualReport(st.student_id)}
                          className="p-3 rounded-xl bg-[#EFE3D0]/70 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] hover:border-[#E76F45]/60 cursor-pointer transition-colors flex justify-between items-center text-xs group"
                        >
                          <div>
                            <div className="flex items-center gap-1.5">
                              <span className={`w-2 h-2 rounded-full ${st.connection_status === 'CONNECTED' ? 'bg-emerald-500 animate-pulse motion-reduce:animate-none' : 'bg-[#5C6660]'}`} />
                              <p className="font-semibold text-[#1D2421] dark:text-[#F4EBDD] group-hover:text-[#E76F45] dark:group-hover:text-[#E6A65D] transition-colors">{st.name}</p>
                            </div>
                            <p className="text-[10px] text-[#5C6660] dark:text-[#A39B8E] font-mono">{st.email}</p>
                          </div>
                          <div className="text-right">
                            <span className="font-mono tabular-nums text-[#E76F45] dark:text-[#E6A65D] font-bold">
                              {st.engagement_score != null ? `${st.engagement_score}%` : '—'}
                            </span>
                            <p className="text-[10px] text-[#253B35] dark:text-emerald-400 font-semibold">
                              {st.state === 'NO_TELEMETRY' ? 'No Telemetry' : st.state}
                            </p>
                          </div>
                        </div>
                      ))
                  ) : (
                    <div className="p-6 rounded-xl bg-[#EFE3D0]/60 dark:bg-[#242825] border border-dashed border-[#D5C5AE] dark:border-[#2C312E] text-center space-y-2">
                      <UserCheck className="w-8 h-8 text-[#E76F45] dark:text-[#E6A65D] mx-auto" />
                      <p className="text-xs font-semibold text-[#1D2421] dark:text-[#F4EBDD]">No students have joined yet.</p>
                      <p className="text-[11px] text-[#5C6660] dark:text-[#A39B8E]">Share Class Code <span className="font-mono text-[#E76F45] dark:text-[#E6A65D] font-bold">{classCode || '—'}</span> or Join Link to invite students.</p>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: AI TEACHER ASSISTANT */}
          {activeTab === 'assistant' && (
            <div className="flex-1 p-4 flex flex-col justify-between overflow-hidden">
              <div className="flex-1 overflow-y-auto space-y-4">
                <div className="p-3.5 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-xs">
                  <p className="font-bold flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4" />
                    <span>AI Teacher Assistant</span>
                  </p>
                  <p className="text-[11px] text-[#5C6660] dark:text-[#E5DCCD] mt-1">
                    Ask questions about class telemetry, difficult concepts, or recommended interventions.
                  </p>
                </div>

                {assistantResponse && (
                  <div className="p-4 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] space-y-2 text-xs text-[#1D2421] dark:text-[#F4EBDD]">
                    <span className="font-bold text-[#E76F45] dark:text-[#E6A65D]">Assistant Response:</span>
                    <p className="leading-relaxed">{assistantResponse}</p>
                  </div>
                )}
              </div>

              <form onSubmit={handleAskAssistant} className="pt-3 border-t border-[#E2D5C1] dark:border-[#2C312E] space-y-2">
                <input
                  type="text"
                  placeholder="e.g. Which topic seems difficult for students?"
                  value={assistantQuery}
                  onChange={(e) => setAssistantQuery(e.target.value)}
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-3 py-2.5 text-xs text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] focus:outline-none focus:border-[#E76F45]"
                />
                <button
                  type="submit"
                  disabled={assistantLoading}
                  className="interactive-btn w-full py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold transition-colors disabled:opacity-60"
                >
                  {assistantLoading ? 'Analyzing...' : 'Ask AI Assistant'}
                </button>
              </form>
            </div>
          )}

          {/* TAB 4: ADAPTIVE QUIZ */}
          {activeTab === 'quiz' && (
            <div className="flex-1 p-4 overflow-y-auto space-y-4">
              {!activeQuiz ? (
                <div className="text-center py-12 space-y-3">
                  <Sparkles className="w-8 h-8 text-[#E76F45] dark:text-[#E6A65D] mx-auto" />
                  <p className="text-xs text-[#5C6660] dark:text-[#A39B8E]">No active quiz. Instructor can launch a state-adaptive micro-quiz anytime.</p>
                </div>
              ) : quizSubmitted ? (
                <div className="p-6 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-center space-y-5">
                  <CheckCircle2 className="w-12 h-12 text-emerald-500 dark:text-emerald-400 mx-auto" />
                  <div>
                    <h4 className="text-base font-bold text-[#1D2421] dark:text-[#F4EBDD]">Quiz Completed</h4>
                    <p className="font-display text-3xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] mt-1 tabular-nums">{quizResult?.score_percentage}% Score</p>
                    <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">{quizResult?.affective_recovery_status}</p>
                  </div>

                  <div className="space-y-3 text-left pt-2 border-t border-[#D5C5AE] dark:border-[#2C312E]">
                    <h5 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider">Answer Review &amp; AI Explanations</h5>
                    {activeQuiz.questions?.map((q: any, qIdx: number) => (
                      <div key={qIdx} className="p-3 rounded-xl bg-white dark:bg-[#1C1F1D] border border-[#E2D5C1] dark:border-[#2C312E] space-y-2 text-xs">
                        <p className="font-semibold text-[#1D2421] dark:text-[#F4EBDD]">{qIdx + 1}. {q.question}</p>
                        <div className="space-y-1">
                          {q.options?.map((opt: string, optIdx: number) => {
                            const isSelected = selectedAnswers[qIdx] === optIdx;
                            const isCorrect = q.correct_index === optIdx;
                            return (
                              <div
                                key={optIdx}
                                className={`p-2 rounded-lg text-xs flex justify-between items-center ${
                                  isCorrect
                                    ? 'bg-emerald-50 dark:bg-emerald-500/20 border border-emerald-300 dark:border-emerald-500/40 text-emerald-800 dark:text-emerald-300 font-semibold'
                                    : isSelected
                                    ? 'bg-rose-50 dark:bg-rose-500/20 border border-rose-300 dark:border-rose-500/40 text-rose-800 dark:text-rose-300'
                                    : 'bg-[#EFE3D0] dark:bg-[#242825] text-[#5C6660] dark:text-[#A39B8E]'
                                }`}
                              >
                                <span>{opt}</span>
                                {isCorrect && <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />}
                              </div>
                            );
                          })}
                        </div>
                        {q.explanation && (
                          <p className="text-[11px] text-[#1D2421] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825] p-2.5 rounded-lg border border-[#D5C5AE] dark:border-[#2C312E] leading-relaxed">
                            <span className="font-bold">AI Explanation:</span> {q.explanation}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-3 rounded-xl bg-[#EFE3D0]/80 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] text-xs">
                    <p className="font-bold">Micro-Quiz: {activeQuiz.topic}</p>
                  </div>

                  {activeQuiz.questions?.map((q: any, qIdx: number) => (
                    <div key={qIdx} className="p-4 rounded-xl bg-[#EFE3D0]/70 dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] space-y-3 text-xs">
                      <p className="font-semibold text-[#1D2421] dark:text-[#F4EBDD]">{qIdx + 1}. {q.question}</p>
                      <div className="space-y-1.5">
                        {q.options?.map((opt: string, optIdx: number) => (
                          <button
                            key={optIdx}
                            onClick={() => {
                              const newAns = [...selectedAnswers];
                              newAns[qIdx] = optIdx;
                              setSelectedAnswers(newAns);
                            }}
                            className={`w-full text-left p-2.5 rounded-lg border text-xs transition-colors ${
                              selectedAnswers[qIdx] === optIdx
                                ? 'bg-[#253B35] dark:bg-[#E76F45] text-white border-[#253B35] dark:border-[#E76F45] font-semibold'
                                : 'bg-white dark:bg-[#1C1F1D] border-[#D5C5AE] dark:border-[#3B423E] text-[#1D2421] dark:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#2C312E]'
                            }`}
                          >
                            {opt}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}

                  <button
                    onClick={handleSubmitQuiz}
                    className="interactive-btn w-full py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs shadow-sm transition-colors"
                  >
                    Submit Quiz Answers
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* INDIVIDUAL STUDENT REPORT MODAL */}
      {showStudentReportModal && selectedStudentReport && (
        <div className="fixed inset-0 z-50 bg-[#121413]/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="animate-modal-enter bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] rounded-3xl max-w-xl w-full p-6 shadow-2xl space-y-6 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E2D5C1] dark:border-[#2C312E] pb-3">
              <div>
                <h3 className="font-display text-lg font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">{selectedStudentReport.student_name}</h3>
                <p className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">{selectedStudentReport.email}</p>
              </div>
              <button
                onClick={() => setShowStudentReportModal(false)}
                aria-label="Close student report"
                className="p-1.5 rounded-xl text-[#5C6660] hover:text-[#1D2421] dark:text-[#A39B8E] dark:hover:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-center">
                <p className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">Attendance</p>
                <p className="text-sm font-bold text-[#E76F45] dark:text-[#E6A65D] mt-0.5">{selectedStudentReport.attendance}</p>
              </div>
              <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-center">
                <p className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">Avg Engagement</p>
                <p className="text-sm font-bold text-[#253B35] dark:text-emerald-400 mt-0.5 tabular-nums">
                  {selectedStudentReport.average_engagement_pct != null ? `${selectedStudentReport.average_engagement_pct}%` : 'No telemetry'}
                </p>
              </div>
              <div className="p-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-center">
                <p className="text-[10px] font-mono text-[#5C6660] dark:text-[#A39B8E] uppercase">Quiz Score</p>
                <p className="text-sm font-bold text-[#E76F45] dark:text-[#E6A65D] mt-0.5 tabular-nums">{selectedStudentReport.quiz_score}</p>
              </div>
            </div>

            <div className="p-3.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">Webcam Telemetry Status:</span>
                <span className="font-semibold text-[#253B35] dark:text-emerald-400">{selectedStudentReport.webcam_status}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">Confusion Events:</span>
                <span className="font-semibold font-mono tabular-nums text-[#9A6B16] dark:text-[#D9A441]">{selectedStudentReport.confusion_events_count}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#5C6660] dark:text-[#A39B8E]">Interventions Received:</span>
                <span className="font-semibold font-mono tabular-nums text-[#E76F45] dark:text-[#E6A65D]">{selectedStudentReport.interventions_received}</span>
              </div>
            </div>

            {/* Topic Analysis */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider">Topic Analysis</h4>
              <div className="space-y-1.5">
                {selectedStudentReport.topic_analysis?.map((item: any, idx: number) => (
                  <div key={idx} className="p-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] flex justify-between text-xs">
                    <span className="text-[#1D2421] dark:text-[#F4EBDD]">{item.topic}</span>
                    <span className={`font-semibold ${item.signal.includes('High Confusion') ? 'text-[#9A6B16] dark:text-[#D9A441]' : 'text-[#253B35] dark:text-emerald-400'}`}>
                      {item.signal}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            {/* Recommendations */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider">Recommended Follow-up</h4>
              <ul className="space-y-1.5">
                {selectedStudentReport.recommendations?.map((rec: string, idx: number) => (
                  <li key={idx} className="text-xs text-[#1D2421] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825] p-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E]">
                    ✓ {rec}
                  </li>
                ))}
              </ul>
            </div>

            <button
              onClick={() => setShowStudentReportModal(false)}
              className="interactive-btn w-full py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white text-xs font-bold transition-colors"
            >
              Close Student Report
            </button>
          </div>
        </div>
      )}

      {/* POST-CLASS REPORT MODAL */}
      {showReportModal && reportData && (
        <div className="fixed inset-0 z-50 bg-[#121413]/75 backdrop-blur-md flex items-center justify-center p-4">
          <div className="animate-modal-enter bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] rounded-3xl max-w-2xl w-full p-8 shadow-2xl space-y-6 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E2D5C1] dark:border-[#2C312E] pb-4">
              <h3 className="font-display text-xl font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2">
                <FileText className="w-6 h-6 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>Post-Class Analytics Report</span>
              </h3>
              <button
                onClick={() => {
                  setShowReportModal(false);
                  navigate('/live');
                }}
                aria-label="Close post-class report"
                className="p-1.5 rounded-xl text-[#5C6660] hover:text-[#1D2421] dark:text-[#A39B8E] dark:hover:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-3 gap-4">
              <div className="p-4 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-center">
                <p className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">Attendance</p>
                <p className="font-display text-xl font-extrabold text-[#E76F45] dark:text-[#E6A65D] mt-1 tabular-nums">
                  {reportData.average_attendance_pct != null ? `${reportData.average_attendance_pct}%` : '—'}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-center">
                <p className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">Avg Engagement</p>
                <p className="font-display text-xl font-extrabold text-[#253B35] dark:text-emerald-400 mt-1 tabular-nums">
                  {reportData.average_engagement != null ? `${reportData.average_engagement}%` : 'No telemetry'}
                </p>
              </div>
              <div className="p-4 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#2C312E] text-center">
                <p className="text-xs font-mono text-[#5C6660] dark:text-[#A39B8E]">Avg Confusion</p>
                <p className="font-display text-xl font-extrabold text-[#9A6B16] dark:text-[#D9A441] mt-1 tabular-nums">
                  {reportData.average_confusion != null ? `${reportData.average_confusion}%` : 'No telemetry'}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider">Difficult Sections Identified</h4>
              {reportData.difficult_sections?.length > 0 ? (
                <ul className="space-y-1.5">
                  {reportData.difficult_sections.map((sec: string, i: number) => (
                    <li key={i} className="text-xs text-[#1D2421] dark:text-[#F4EBDD] bg-[#EFE3D0] dark:bg-[#242825] p-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E]">
                      • {sec}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] bg-[#EFE3D0] dark:bg-[#242825] p-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E]">
                  No difficult sections identified (insufficient confusion telemetry).
                </p>
              )}
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-bold text-[#1D2421] dark:text-[#F4EBDD] uppercase tracking-wider">AI Pedagogical Recommendations</h4>
              {reportData.ai_recommendations?.length > 0 ? (
                <ul className="space-y-1.5">
                  {reportData.ai_recommendations.map((rec: string, i: number) => (
                    <li key={i} className="text-xs text-[#1D2421] dark:text-[#E6A65D] bg-[#EFE3D0] dark:bg-[#242825] p-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E]">
                      ✓ {rec}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] bg-[#EFE3D0] dark:bg-[#242825] p-2.5 rounded-xl border border-[#D5C5AE] dark:border-[#2C312E]">
                  No recommendations generated (insufficient session evidence).
                </p>
              )}
            </div>

            <div className="flex gap-3 pt-2">
              <button
                onClick={handleExportCSV}
                className="interactive-btn flex-1 py-3 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] text-[#E76F45] dark:text-[#E6A65D] font-bold text-xs border border-[#D5C5AE] dark:border-[#3B423E] flex items-center justify-center gap-2 transition-colors"
              >
                <Download className="w-4 h-4" />
                <span>Export CSV Report</span>
              </button>

              <button
                onClick={() => {
                  setShowReportModal(false);
                  navigate('/live');
                }}
                className="interactive-btn flex-1 py-3 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs shadow-sm transition-colors"
              >
                Close &amp; Return to Dashboard
              </button>
            </div>
          </div>
        </div>
      )}

      {/* LEAVE CLASS CONFIRMATION MODAL */}
      {showLeaveModal && (
        <div className="fixed inset-0 bg-[#121413]/75 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="animate-modal-enter bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-2xl text-center">
            <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center mx-auto">
              <LogOut className="w-6 h-6" />
            </div>
            <div>
              <h3 className="font-display text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD]">Leave this class?</h3>
              <p className="text-xs text-[#5C6660] dark:text-[#A39B8E] mt-1">You will disconnect from the live room and return to your Student Dashboard.</p>
            </div>
            <div className="flex gap-3 pt-2">
              <button
                onClick={() => setShowLeaveModal(false)}
                className="interactive-btn flex-1 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#5C6660] dark:text-[#E5DCCD] text-xs font-semibold transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmLeave}
                className="interactive-btn flex-1 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm transition-colors"
              >
                Leave Class
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TEACHER AI LIVE QUIZ GENERATOR MODAL */}
      {showLaunchQuizModal && (
        <div className="fixed inset-0 bg-[#121413]/75 backdrop-blur-md flex items-center justify-center z-50 p-4">
          <div className="animate-modal-enter bg-[#FAF6EE] dark:bg-[#1C1F1D] border border-[#D5C5AE] dark:border-[#2C312E] rounded-3xl p-6 max-w-lg w-full space-y-5 shadow-2xl relative">
            <div className="flex items-center justify-between border-b border-[#E2D5C1] dark:border-[#2C312E] pb-3">
              <h3 className="font-display text-base font-extrabold text-[#1D2421] dark:text-[#F4EBDD] flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D]" />
                <span>AI Live Quiz Generator</span>
              </h3>
              <button
                onClick={() => setShowLaunchQuizModal(false)}
                aria-label="Close AI quiz generator"
                className="p-1.5 rounded-xl text-[#5C6660] hover:text-[#1D2421] dark:text-[#A39B8E] dark:hover:text-[#F4EBDD] hover:bg-[#EFE3D0] dark:hover:bg-[#242825] transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleGenerateAndLaunchQuiz} className="space-y-4">
              {/* Quiz Topic */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#5C6660] dark:text-[#E5DCCD]">Quiz Topic / Concept Title</label>
                <input
                  type="text"
                  required
                  placeholder="e.g. Convolutional Neural Networks & Backpropagation"
                  value={quizTopicInput}
                  onChange={(e) => setQuizTopicInput(e.target.value)}
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-3 py-2 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#E76F45]"
                />
              </div>

              {/* Difficulty & Question Count */}
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#5C6660] dark:text-[#E5DCCD]">Difficulty Level</label>
                  <select
                    value={quizDifficulty}
                    onChange={(e: any) => setQuizDifficulty(e.target.value)}
                    className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-3 py-2 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#E76F45]"
                  >
                    <option value="EASY">Easy (Core Definitions)</option>
                    <option value="MEDIUM">Medium (Balanced Applications)</option>
                    <option value="HARD">Hard (Advanced Problem Solving)</option>
                    <option value="ADAPTIVE">Adaptive (Dynamic Real-Time)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-[#5C6660] dark:text-[#E5DCCD]">Number of Questions</label>
                  <select
                    value={quizNumQuestions}
                    onChange={(e: any) => setQuizNumQuestions(Number(e.target.value))}
                    className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl px-3 py-2 text-xs text-[#1D2421] dark:text-[#F4EBDD] focus:outline-none focus:border-[#E76F45]"
                  >
                    <option value={3}>3 Questions (Micro-Check)</option>
                    <option value={5}>5 Questions (Standard Quiz)</option>
                    <option value={10}>10 Questions (Full Diagnostic)</option>
                  </select>
                </div>
              </div>

              {/* Lecture Notes & Textbook File Upload */}
              <div className="space-y-1.5">
                <div className="flex justify-between items-center">
                  <label className="text-xs font-semibold text-[#5C6660] dark:text-[#E5DCCD]">Upload Notes / Textbook (Optional)</label>
                  {quizFileName && <span className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">{quizFileName}</span>}
                </div>

                <label className="border-2 border-dashed border-[#D5C5AE] dark:border-[#3B423E] hover:border-[#E76F45]/60 rounded-xl p-3 flex flex-col items-center justify-center cursor-pointer bg-[#EFE3D0] dark:bg-[#242825] transition-colors text-center">
                  <FileUp className="w-5 h-5 text-[#E76F45] dark:text-[#E6A65D] mb-1" />
                  <span className="text-[11px] font-semibold text-[#1D2421] dark:text-[#F4EBDD]">
                    {quizFileName ? `Attached: ${quizFileName}` : 'Click to Upload PDF, TXT, MD, or DOC file'}
                  </span>
                  <span className="text-[10px] text-[#5C6660] dark:text-[#A39B8E]">AI will ground quiz questions in this document</span>
                  <input
                    type="file"
                    accept=".txt,.md,.pdf,.doc,.docx,.json,.csv"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>

              {/* Paste Text Notes Area */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-[#5C6660] dark:text-[#E5DCCD]">Or Paste Textbook / Lecture Notes Excerpt</label>
                <textarea
                  rows={3}
                  placeholder="Paste lecture notes or textbook excerpt here..."
                  value={quizNotesText}
                  onChange={(e) => setQuizNotesText(e.target.value)}
                  className="w-full bg-[#EFE3D0] dark:bg-[#242825] border border-[#D5C5AE] dark:border-[#3B423E] rounded-xl p-3 text-xs text-[#1D2421] dark:text-[#F4EBDD] placeholder-[#5C6660] dark:placeholder-[#A39B8E] focus:outline-none focus:border-[#E76F45] resize-none font-mono"
                />
              </div>

              {/* Actions */}
              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLaunchQuizModal(false)}
                  className="interactive-btn flex-1 py-2.5 rounded-xl bg-[#EFE3D0] dark:bg-[#242825] hover:bg-[#E2D5C1] dark:hover:bg-[#2C312E] border border-[#D5C5AE] dark:border-[#3B423E] text-[#5C6660] dark:text-[#E5DCCD] text-xs font-semibold transition-colors"
                >
                  Cancel
                </button>

                <button
                  type="submit"
                  disabled={isGeneratingQuiz}
                  className="interactive-btn flex-1 py-2.5 rounded-xl bg-[#253B35] hover:bg-[#1D2F2A] dark:bg-[#E76F45] dark:hover:bg-[#D45E34] text-white font-bold text-xs shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {isGeneratingQuiz ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin motion-reduce:animate-none text-white" />
                      <span>Generating Quiz with AI...</span>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-4 h-4" />
                      <span>Generate &amp; Launch Quiz</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default LiveClassroomView;
