import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const readSrc = (relPath) =>
  fs.readFileSync(path.resolve(import.meta.dirname, '..', relPath), 'utf8');

test('30s threshold, relaxed pitch/yaw, and non-low-engagement HUD badges are configured', () => {
  const cfg = readSrc('src/services/learnerConfig.ts');
  const clf = readSrc('src/services/learnerStateClassifier.ts');
  const hud = readSrc('src/components/vision/AffectiveHUD.tsx');
  const ctx = readSrc('src/context/AffectiveContext.tsx');

  assert.match(cfg, /HEAD_YAW_THRESHOLD_DEG:\s*22/);
  assert.match(cfg, /HEAD_PITCH_DOWN_THRESHOLD_DEG:\s*22/);
  assert.match(clf, /SUSTAINED_LOW_MS:\s*30000/);
  assert.match(clf, /isProbableDistraction && this\.offTaskDurationMs >= 15000/);

  // HUD must distinguish ENGAGED and INSUFFICIENT_DATA from LOW_ENGAGEMENT
  assert.match(hud, /stateInfo\.state === 'ENGAGED'[\s\S]*?label:\s*'Engaged'/);
  assert.match(hud, /stateInfo\.state === 'INSUFFICIENT_DATA'[\s\S]*?label:\s*'Calibrating…'/);

  // AffectiveContext must feed learnerStateClassifier locally even when telemetryConsent is false
  assert.match(ctx, /if \(telemetryConsentRef\.current\)[\s\S]*?else\s*\{[\s\S]*?learnerStateClassifier\.classify\(/);
});

test('LearningPlayer polls cleanly without metrics.attention reset and auto-pops quiz interventions', () => {
  const lp = readSrc('src/components/student/LearningPlayer.tsx');

  // Polling effect must NOT include metrics.attention in dependency array
  assert.match(lp, /\}, \[courseId, moduleId, isMonitoring, checkinOffer, showQuizModal\]\);/);
  // Auto-pops AdaptiveQuizModal on MICRO_QUIZ / INTERACTIVE_QUIZ / TARGETED_QUIZ
  assert.match(lp, /itype === 'MICRO_QUIZ'[\s\S]*?setShowQuizModal\(true\)/);
  // YouTube player tracks infoDelivery currentTime and supports seekTo + Interactive Quiz button
  assert.match(lp, /data\?\.event === 'infoDelivery'/);
  assert.match(lp, /func:\s*'seekTo'/);
  assert.match(lp, /Interactive Quiz/);
});

test('AITutorSidebar allows unlocking/editing timestamp, passes activeTimestampSeconds, and shows honest grounding badge', () => {
  const sidebar = readSrc('src/components/student/AITutorSidebar.tsx');

  assert.match(sidebar, /parseTimestampInput/);
  assert.match(sidebar, /aria-label="Set video timestamp"/);
  assert.match(sidebar, /PINNED ×/);
  assert.match(sidebar, /Sync to live/);
  assert.match(sidebar, /current_timestamp:\s*activeTimestampSeconds/);
  assert.match(sidebar, /msg\.grounding_type === 'VIDEO_GROUNDED' \? 'VIDEO GROUNDED' : 'COURSE \/ FALLBACK'/);
});
