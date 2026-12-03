import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

const timerPath = path.resolve(process.cwd(), 'src/utils/finalAssessmentTimer.ts');
const panelPath = path.resolve(process.cwd(), 'src/components/student/FinalAssessmentPanel.tsx');
const timerSource = fs.readFileSync(timerPath, 'utf-8');
const panelSource = fs.readFileSync(panelPath, 'utf-8');

const transpiled = ts.transpileModule(timerSource, {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
}).outputText;

const modUrl = `data:text/javascript;base64,${Buffer.from(transpiled).toString('base64')}`;
const mod = await import(modUrl);

test('computeInitialRemainingSeconds uses server-provided remaining_seconds over client clock', () => {
  assert.equal(mod.computeInitialRemainingSeconds({ time_limit_minutes: null }), null);
  assert.equal(
    mod.computeInitialRemainingSeconds({
      time_limit_minutes: 10,
      remaining_seconds: 342,
      expires_at: '2026-11-27T10:10:00Z',
      server_now: '2026-11-27T10:04:18Z',
    }),
    342
  );
  // Clamps negative values to 0
  assert.equal(
    mod.computeInitialRemainingSeconds({ time_limit_minutes: 10, remaining_seconds: -5 }),
    0
  );
});

test('computeMonotonicRemainingSeconds counts down monotonically and ignores wall-clock jumps', () => {
  assert.equal(mod.computeMonotonicRemainingSeconds(600, 1000, 1000), 600);
  assert.equal(mod.computeMonotonicRemainingSeconds(600, 1000, 61000), 540);
  assert.equal(mod.computeMonotonicRemainingSeconds(600, 1000, 700000), 0);
});

test('getTimerWarningLevel triggers 5-min, 1-min, and expired thresholds accurately', () => {
  assert.equal(mod.getTimerWarningLevel(null), 'normal');
  assert.equal(mod.getTimerWarningLevel(301), 'normal');
  assert.equal(mod.getTimerWarningLevel(300), 'warning_5m');
  assert.equal(mod.getTimerWarningLevel(61), 'warning_5m');
  assert.equal(mod.getTimerWarningLevel(60), 'critical_1m');
  assert.equal(mod.getTimerWarningLevel(1), 'critical_1m');
  assert.equal(mod.getTimerWarningLevel(0), 'expired');
});

test('formatCountdown formats MM:SS and HH:MM:SS cleanly', () => {
  assert.equal(mod.formatCountdown(0), '00:00');
  assert.equal(mod.formatCountdown(65), '01:05');
  assert.equal(mod.formatCountdown(3661), '01:01:01');
});

test('extractAssessmentErrorMessage parses structured ASSESSMENT_TIME_EXPIRED errors', () => {
  const res = mod.extractAssessmentErrorMessage(
    {
      response: {
        data: {
          detail: {
            code: 'ASSESSMENT_TIME_EXPIRED',
            message: 'Assessment time limit expired.',
          },
        },
      },
    },
    'Fallback'
  );
  assert.equal(res.isExpired, true);
  assert.equal(res.message, 'Assessment time limit expired.');
});

test('FinalAssessmentPanel implements timer cleanup, confirmation modal, auto-submit, and duplicate guard', () => {
  assert.match(panelSource, /window\.clearInterval\(intervalId\)/);
  assert.match(panelSource, /document\.removeEventListener\('visibilitychange'/);
  assert.match(panelSource, /window\.removeEventListener\('online'/);
  assert.match(panelSource, /Confirm Final Assessment Submission/);
  assert.match(panelSource, /unansweredCount/);
  assert.match(panelSource, /autoSubmitTriggeredRef\.current/);
  assert.match(panelSource, /submittingRef\.current/);
  assert.match(panelSource, /executeSubmission\(true\)/);
  assert.match(panelSource, /!assessment\.proctoring_required/);
  assert.match(panelSource, /sessionStorage\.setItem/);
  assert.match(panelSource, /sessionStorage\.getItem/);
  assert.match(panelSource, /answersRef\.current/);
});
