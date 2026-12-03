import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FRONTEND_DIR = process.cwd().endsWith('frontend')
  ? process.cwd()
  : path.resolve(process.cwd(), 'frontend');
const FRONTEND_SRC = path.join(FRONTEND_DIR, 'src');
const BACKEND_LIVE_CLASSES = path.resolve(FRONTEND_DIR, '..', 'backend', 'app', 'api', 'v1', 'live_classes.py');

async function loadLiveClassroomHelpers() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(
    os.tmpdir(),
    `eduflow_webrtc_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`
  );

  const entrySrc = `
    export {
      DEFAULT_RTC_CONFIG,
      extractPeerUserId,
      extractTargetUserId,
      shouldHandleSignalingMessage,
      cleanupPeerConnection,
      cleanupAllPeerConnections,
      stopMediaStreamCleanly,
      closeWebSocketCleanly,
      createAndSendOfferToPeer,
      handleSignalingMessage,
      buildTelemetryPayload
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'pages/LiveClassroomView.tsx'))};
  `;

  await build({
    stdin: { contents: entrySrc, resolveDir: FRONTEND_SRC, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: tmpOut,
    plugins: [
      {
        name: 'stub-react-ui-externals',
        setup(b) {
          b.onResolve(
            {
              filter: /^(react|react-dom|react-router-dom|lucide-react|\.\.\/context\/.*|\.\.\/services\/.*|\.\.\/components\/.*)$/,
            },
            (args) => ({ path: args.path, namespace: 'stub-ui' })
          );
          b.onLoad({ filter: /.*/, namespace: 'stub-ui' }, () => ({
            contents: `
              export const useState = (v) => [v, () => {}];
              export const useEffect = () => {};
              export const useRef = (v) => ({ current: v });
              export const useParams = () => ({});
              export const useNavigate = () => () => {};
              export const useAuth = () => ({ user: null });
              export const useAffective = () => ({ metrics: {}, status: 'OFFLINE', faceDetected: false });
              export const getStoredToken = () => null;
              export const StatePanel = () => null;
              export const Camera = () => null;
              export const CameraOff = () => null;
              export const Mic = () => null;
              export const MicOff = () => null;
              export const Monitor = () => null;
              export const StopCircle = () => null;
              export const MessageSquare = () => null;
              export const HelpCircle = () => null;
              export const Users = () => null;
              export const BarChart2 = () => null;
              export const Sparkles = () => null;
              export const Send = () => null;
              export const Play = () => null;
              export const AlertTriangle = () => null;
              export const CheckCircle2 = () => null;
              export const FileText = () => null;
              export const X = () => null;
              export const ArrowLeft = () => null;
              export const RefreshCw = () => null;
              export const Video = () => null;
              export const ExternalLink = () => null;
              export const UserCheck = () => null;
              export const Download = () => null;
              export const Search = () => null;
              export const LogOut = () => null;
              export const Upload = () => null;
              export const FileUp = () => null;
              export const Check = () => null;
              export default {};
            `,
            loader: 'js',
          }));
        },
      },
    ],
  });

  const mod = await import(pathToFileURL(tmpOut).href);
  return { mod, tmpOut };
}

function createFakeTrack(id = 'track-1') {
  return {
    id,
    stopped: false,
    onended: () => {},
    stop() {
      this.stopped = true;
    },
  };
}

function createFakeStream(tracks = [createFakeTrack('v1'), createFakeTrack('a1')]) {
  return {
    id: `stream-${Math.random().toString(16).slice(2)}`,
    tracks,
    getTracks() {
      return this.tracks;
    },
  };
}

function createFakePeerConnection() {
  const remoteTrack = createFakeTrack('remote-v1');
  const pc = {
    connectionState: 'new',
    iceConnectionState: 'new',
    localDescription: null,
    remoteDescription: null,
    addedTracks: [],
    addedIceCandidates: [],
    closed: false,
    onconnectionstatechange: null,
    oniceconnectionstatechange: null,
    onicecandidate: null,
    ontrack: null,
    onnegotiationneeded: null,
    addTrack(track, stream) {
      this.addedTracks.push({ track, stream });
    },
    async createOffer() {
      return { type: 'offer', sdp: 'fake-offer-sdp' };
    },
    async createAnswer() {
      return { type: 'answer', sdp: 'fake-answer-sdp' };
    },
    async setLocalDescription(desc) {
      this.localDescription = desc;
    },
    async setRemoteDescription(desc) {
      this.remoteDescription = desc;
    },
    async addIceCandidate(candidate) {
      this.addedIceCandidates.push(candidate);
    },
    getReceivers() {
      return [{ track: remoteTrack }];
    },
    close() {
      this.closed = true;
      this.connectionState = 'closed';
    },
    _remoteTrack: remoteTrack,
  };
  return pc;
}

function createFakeWebSocket(readyState = 1) {
  const sent = [];
  return {
    readyState,
    sent,
    closed: false,
    onopen: () => {},
    onerror: () => {},
    onclose: () => {},
    onmessage: () => {},
    send(data) {
      sent.push(JSON.parse(data));
    },
    close() {
      this.closed = true;
      this.readyState = 3;
    },
  };
}

test('Multi-peer signaling routing creates isolated RTCPeerConnections per user_id and routes answers/ICE without echo', async () => {
  const { mod, tmpOut } = await loadLiveClassroomHelpers();
  try {
    const peers = new Map();
    const ws = createFakeWebSocket(1);
    const localStream = createFakeStream();
    const ctx = {
      peers,
      localUserId: 'teacher-1',
      isTeacher: true,
      localStream,
      ws,
      createPeerConnection: () => createFakePeerConnection(),
    };

    // Teacher sends targeted offers to two students
    await mod.createAndSendOfferToPeer(ctx, 'student-10');
    await mod.createAndSendOfferToPeer(ctx, 'student-20');

    assert.equal(peers.size, 2);
    assert.ok(peers.has('student-10'));
    assert.ok(peers.has('student-20'));
    assert.notEqual(peers.get('student-10'), peers.get('student-20'));

    assert.equal(ws.sent.length, 2);
    assert.equal(ws.sent[0].type, 'OFFER');
    assert.equal(ws.sent[0].target_user_id, 'student-10');
    assert.equal(ws.sent[1].target_user_id, 'student-20');

    // Echoed message from self must be ignored
    assert.equal(
      mod.shouldHandleSignalingMessage(
        { type: 'OFFER', sender_user_id: 'teacher-1', target_user_id: 'student-10' },
        'teacher-1'
      ),
      false
    );

    // Message targeted to another user must be ignored
    assert.equal(
      mod.shouldHandleSignalingMessage(
        { type: 'OFFER', sender_user_id: 'teacher-1', target_user_id: 'student-20' },
        'student-10'
      ),
      false
    );

    // Student-10 sends ANSWER -> only student-10's PC receives remoteDescription
    await mod.handleSignalingMessage(ctx, {
      type: 'ANSWER',
      target_user_id: 'teacher-1',
      sender_user_id: 'student-10',
      payload: { sdp: { type: 'answer', sdp: 'ans-10' }, sender_user_id: 'student-10' },
    });

    assert.deepEqual(peers.get('student-10').remoteDescription, { type: 'answer', sdp: 'ans-10' });
    assert.equal(peers.get('student-20').remoteDescription, null);

    // Student-20 sends ICE_CANDIDATE -> only student-20's PC receives candidate
    await mod.handleSignalingMessage(ctx, {
      type: 'ICE_CANDIDATE',
      target_user_id: 'teacher-1',
      sender_user_id: 'student-20',
      payload: { candidate: { candidate: 'cand-20' }, sender_user_id: 'student-20' },
    });

    assert.equal(peers.get('student-10').addedIceCandidates.length, 0);
    assert.deepEqual(peers.get('student-20').addedIceCandidates, [{ candidate: 'cand-20' }]);
  } finally {
    fs.rmSync(tmpOut, { force: true });
  }
});

test('Late joiner receives targeted OFFER from teacher and responds with targeted ANSWER', async () => {
  const { mod, tmpOut } = await loadLiveClassroomHelpers();
  try {
    const teacherPeers = new Map();
    const teacherWs = createFakeWebSocket(1);
    const localStream = createFakeStream();
    const teacherCtx = {
      peers: teacherPeers,
      localUserId: 'teacher-1',
      isTeacher: true,
      localStream,
      ws: teacherWs,
      createPeerConnection: () => createFakePeerConnection(),
    };

    // Broadcast already running for student-1
    await mod.createAndSendOfferToPeer(teacherCtx, 'student-1');
    assert.equal(teacherPeers.size, 1);

    // Late joiner student-2 arrives
    await mod.createAndSendOfferToPeer(teacherCtx, 'student-2');
    assert.equal(teacherPeers.size, 2);
    const lateOffer = teacherWs.sent.find((m) => m.type === 'OFFER' && m.target_user_id === 'student-2');
    assert.ok(lateOffer, 'Expected targeted OFFER for late joiner student-2');
    assert.equal(teacherPeers.get('student-2').addedTracks.length, 2);

    // Student-2 processes the OFFER
    const studentPeers = new Map();
    const studentWs = createFakeWebSocket(1);
    let receivedStream = null;
    const studentCtx = {
      peers: studentPeers,
      localUserId: 'student-2',
      isTeacher: false,
      localStream: null,
      ws: studentWs,
      createPeerConnection: () => createFakePeerConnection(),
      onRemoteStream: (stream) => {
        receivedStream = stream;
      },
    };

    await mod.handleSignalingMessage(studentCtx, lateOffer);
    assert.equal(studentPeers.size, 1);
    assert.ok(studentPeers.has('teacher-1'));
    assert.equal(studentWs.sent.length, 1);
    assert.equal(studentWs.sent[0].type, 'ANSWER');
    assert.equal(studentWs.sent[0].target_user_id, 'teacher-1');
    assert.equal(studentWs.sent[0].sender_user_id, 'student-2');

    // Simulate remote track arrival
    const remoteStream = createFakeStream();
    studentPeers.get('teacher-1').ontrack({ streams: [remoteStream] });
    assert.equal(receivedStream, remoteStream);
  } finally {
    fs.rmSync(tmpOut, { force: true });
  }
});

test('Disconnect, failure, and cleanup release all RTCPeerConnections, tracks, listeners, and WebSocket', async () => {
  const { mod, tmpOut } = await loadLiveClassroomHelpers();
  try {
    const peers = new Map();
    const ws = createFakeWebSocket(1);
    const localStream = createFakeStream();
    const statuses = [];
    const failedPeers = [];

    const ctx = {
      peers,
      localUserId: 'teacher-1',
      isTeacher: true,
      localStream,
      ws,
      createPeerConnection: () => createFakePeerConnection(),
      onStatusChange: (s) => statuses.push(s),
      onPeerFailed: (id) => failedPeers.push(id),
    };

    const pc1 = await mod.createAndSendOfferToPeer(ctx, 'student-1');
    const pc2 = await mod.createAndSendOfferToPeer(ctx, 'student-2');
    assert.equal(peers.size, 2);

    // Simulate ICE/connection failure on student-1
    pc1.connectionState = 'failed';
    pc1.onconnectionstatechange();
    assert.deepEqual(failedPeers, ['student-1']);
    assert.equal(pc1.closed, true);
    assert.equal(pc1._remoteTrack.stopped, true);
    assert.equal(pc1.onconnectionstatechange, null);
    assert.equal(pc1.onicecandidate, null);
    assert.equal(peers.has('student-1'), false);
    assert.equal(peers.has('student-2'), true);

    // Cleanup remaining peers, local stream, and WebSocket
    mod.cleanupAllPeerConnections(peers);
    assert.equal(peers.size, 0);
    assert.equal(pc2.closed, true);

    mod.stopMediaStreamCleanly(localStream);
    for (const t of localStream.getTracks()) {
      assert.equal(t.stopped, true);
      assert.equal(t.onended, null);
    }

    mod.closeWebSocketCleanly(ws);
    assert.equal(ws.closed, true);
    assert.equal(ws.onopen, null);
    assert.equal(ws.onerror, null);
    assert.equal(ws.onclose, null);
    assert.equal(ws.onmessage, null);
  } finally {
    fs.rmSync(tmpOut, { force: true });
  }
});

test('Reconnection tears down stale peer connections and cleanly establishes fresh ones', async () => {
  const { mod, tmpOut } = await loadLiveClassroomHelpers();
  try {
    const peers = new Map();
    const ws1 = createFakeWebSocket(1);
    const localStream = createFakeStream();
    const ctx1 = {
      peers,
      localUserId: 'teacher-1',
      isTeacher: true,
      localStream,
      ws: ws1,
      createPeerConnection: () => createFakePeerConnection(),
    };

    const stalePc = await mod.createAndSendOfferToPeer(ctx1, 'student-1');
    assert.equal(peers.size, 1);

    // Reconnection: close old WS, clean up stale peers, open new WS and re-offer
    mod.closeWebSocketCleanly(ws1);
    mod.cleanupAllPeerConnections(peers);
    assert.equal(stalePc.closed, true);
    assert.equal(peers.size, 0);

    const ws2 = createFakeWebSocket(1);
    const ctx2 = { ...ctx1, ws: ws2 };
    const freshPc = await mod.createAndSendOfferToPeer(ctx2, 'student-1');
    assert.equal(peers.size, 1);
    assert.notEqual(freshPc, stalePc);
    assert.equal(freshPc.closed, false);
    assert.equal(ws2.sent.length, 1);
    assert.equal(ws2.sent[0].type, 'OFFER');
  } finally {
    fs.rmSync(tmpOut, { force: true });
  }
});

test('buildTelemetryPayload uses genuine AffectiveContext metrics and omits unavailable/insufficient telemetry', async () => {
  const { mod, tmpOut } = await loadLiveClassroomHelpers();
  try {
    // Camera off -> omit
    assert.equal(
      mod.buildTelemetryPayload(1, false, 'CONNECTED', {
        attention: 0.9,
        confusion: 0.1,
        engagement: 0.85,
        primary_state: 'ENGAGED',
        fps: 15,
      }),
      null
    );

    // Vision offline -> omit
    assert.equal(
      mod.buildTelemetryPayload(1, true, 'OFFLINE', {
        attention: 0.9,
        confusion: 0.1,
        engagement: 0.85,
        primary_state: 'ENGAGED',
        fps: 15,
      }),
      null
    );

    // INSUFFICIENT_DATA -> omit
    assert.equal(
      mod.buildTelemetryPayload(1, true, 'CONNECTED', {
        attention: null,
        confusion: null,
        engagement: null,
        primary_state: 'INSUFFICIENT_DATA',
        fps: 0,
      }),
      null
    );

    // Valid AffectiveContext metrics -> genuine payload
    const payload = mod.buildTelemetryPayload(
      7,
      true,
      'CONNECTED',
      {
        attention: 0.76,
        confusion: 0.24,
        boredom: 0.05,
        engagement: 0.81,
        distraction: 0.09,
        cognitive_load: 0.42,
        primary_state: 'ENGAGED',
        fps: 24,
      },
      123
    );

    assert.deepEqual(payload, {
      class_id: 7,
      timestamp_seconds: 123,
      attention: 0.76,
      confusion: 0.24,
      boredom: 0.05,
      engagement: 0.81,
      distraction: 0.09,
      cognitive_load: 0.42,
      webcam_active: true,
      primary_state: 'ENGAGED',
    });
  } finally {
    fs.rmSync(tmpOut, { force: true });
  }
});

test('Static guarantees: no fabricated 0.88/0.12/FOCUSED telemetry or OPENCV VISION overlay, and backend routes target_user_id', () => {
  const frontendSrc = fs.readFileSync(path.join(FRONTEND_SRC, 'pages/LiveClassroomView.tsx'), 'utf-8');
  const backendSrc = fs.readFileSync(BACKEND_LIVE_CLASSES, 'utf-8');

  assert.equal(frontendSrc.includes('0.88'), false);
  assert.equal(frontendSrc.includes('OPENCV VISION'), false);
  assert.equal(frontendSrc.includes('Gaze:'), false);
  assert.equal(frontendSrc.includes('useAffective'), true);
  assert.equal(frontendSrc.includes('setCameraActive(false)'), true);
  assert.equal(frontendSrc.includes('Map<string, RTCPeerConnection>'), true);

  assert.equal(backendSrc.includes('target_user_id'), true);
  assert.equal(backendSrc.includes('exclude_websocket=websocket'), true);
  assert.equal(backendSrc.includes('send_to_user'), true);
});
