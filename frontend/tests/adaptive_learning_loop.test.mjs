import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const FRONTEND_SRC = path.resolve(process.cwd(), 'src');

test('types/index.ts defines AdaptiveSupportContent, AdaptiveActionOutcomeResponse, and jump_back_timestamp_seconds', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'types/index.ts'), 'utf-8');
  assert.match(src, /export interface AdaptiveCheckinNextAction[\s\S]*?jump_back_timestamp_seconds\?:\s*number \| null;/);
  assert.match(src, /export interface AdaptiveSupportContent/);
  assert.match(src, /transcript_grounded:\s*\{/);
  assert.match(src, /ai_elaboration:\s*\{/);
  assert.match(src, /export interface AdaptiveActionOutcomeResponse/);
  assert.match(src, /outcome:\s*'completed' \| 'dismissed'/);
});

test('services/api.ts exposes adaptiveApi.getSupportContent and adaptiveApi.recordActionOutcome', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'services/api.ts'), 'utf-8');
  assert.match(src, /getSupportContent:\s*async/);
  assert.match(src, /\/adaptive\/interventions\/\$\{encodeURIComponent\(sessionId\)\}\/support/);
  assert.match(src, /recordActionOutcome:\s*async/);
  assert.match(src, /\/adaptive\/interventions\/\$\{encodeURIComponent\(sessionId\)\}\/action-outcome/);
});

test('AdaptiveQuizModal renders Recommended Support Workspace with transcript vs AI separation and outcome actions', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/AdaptiveQuizModal.tsx'), 'utf-8');
  assert.match(src, /playbackPositionSeconds\?:\s*number/);
  assert.match(src, /adaptiveApi\.getSupportContent\(checkinSessionId/);
  assert.match(src, /adaptiveApi\.recordActionOutcome\(checkinSessionId/);
  assert.match(src, /Recommended Support Workspace/);
  assert.match(src, /Grounded in Lesson Transcript/);
  assert.match(src, /Learning Support Explanation/);
  assert.match(src, /Show Example/);
  assert.match(src, /Explain Differently/);
  assert.match(src, /Break Into Steps/);
  assert.match(src, /Summarize/);
  assert.match(src, /Practice Question/);
  assert.match(src, /Jump to Lesson Section/);
  assert.match(src, /Mark Support Complete/);
  assert.match(src, /Dismiss \/ Resume Video/);
  assert.match(src, /Continue in AI Tutor/);
});

test('LearningPlayer passes playbackPositionSeconds and dispatches eduflow:open-explainer with autoSend', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/LearningPlayer.tsx'), 'utf-8');
  assert.match(src, /playbackPositionSeconds=/);
  assert.match(src, /new CustomEvent\('eduflow:open-explainer'/);
  assert.match(src, /autoSend:\s*true/);
  assert.doesNotMatch(src, /document\.querySelector\('textarea/);
});

test('AITutorSidebar listens for eduflow:open-explainer and handles autoSend without stale closures', () => {
  const src = fs.readFileSync(path.join(FRONTEND_SRC, 'components/student/AITutorSidebar.tsx'), 'utf-8');
  assert.match(src, /window\.addEventListener\('eduflow:open-explainer',\s*handleOpenExplainer\)/);
  assert.match(src, /e\?\.detail\?\.autoSend/);
  assert.match(src, /pendingAutoSend/);
  assert.match(src, /handleSendRef/);
});
