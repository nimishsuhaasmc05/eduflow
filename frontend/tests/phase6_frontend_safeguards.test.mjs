import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const FRONTEND_DIR = process.cwd();
const FRONTEND_SRC = path.join(FRONTEND_DIR, 'src');

async function loadPhase6Modules() {
  const { build } = await import('esbuild');
  const tmpOut = path.join(
    os.tmpdir(),
    `eduflow_phase6_${Date.now()}_${Math.random().toString(16).slice(2)}.mjs`
  );

  const entrySrc = `
    export {
      createSingleFlightRefreshHandler,
      isAuthRefreshExcludedUrl,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'services/authRefresh.ts'))};
    export { buildCertificateDisplayData } from ${JSON.stringify(path.join(FRONTEND_SRC, 'utils/certificate.ts'))};
    export {
      deriveModuleStartOffset,
      getYouTubeEmbedUrl,
      getYouTubeWatchUrl,
    } from ${JSON.stringify(path.join(FRONTEND_SRC, 'utils/video.ts'))};
  `;

  await build({
    stdin: { contents: entrySrc, resolveDir: FRONTEND_SRC, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: tmpOut,
  });

  const mod = await import(pathToFileURL(tmpOut).href);
  return { mod, tmpOut };
}

function createMemoryStorage(initial = {}) {
  const store = { ...initial };
  return {
    store,
    getAccessToken: () => store.eduflow_token || null,
    getRefreshToken: () => store.eduflow_refresh_token || null,
    setTokens: (accessToken, refreshToken) => {
      store.eduflow_token = accessToken;
      if (refreshToken) {
        store.eduflow_refresh_token = refreshToken;
      }
    },
    clearTokens: () => {
      delete store.eduflow_token;
      delete store.eduflow_refresh_token;
    },
  };
}

test('B1: single-flight 401 refresh coalesces concurrent 401s and updates rotated tokens', async (t) => {
  const { mod, tmpOut } = await loadPhase6Modules();
  t.after(() => {
    try { fs.unlinkSync(tmpOut); } catch {}
  });

  const storage = createMemoryStorage({
    eduflow_token: 'expired-access',
    eduflow_refresh_token: 'refresh-1',
  });

  let refreshCalls = 0;
  const retriedTokens = [];
  let authFailures = 0;

  const handler = mod.createSingleFlightRefreshHandler({
    storage,
    requestRefresh: async (rt) => {
      refreshCalls += 1;
      assert.equal(rt, 'refresh-1');
      await new Promise((r) => setTimeout(r, 20));
      return {
        access_token: 'fresh-access',
        refresh_token: 'refresh-2',
        token_type: 'bearer',
      };
    },
    retryRequest: async (config) => {
      retriedTokens.push(config.headers.Authorization);
      return { status: 200, url: config.url };
    },
    onAuthFailure: () => {
      authFailures += 1;
    },
  });

  const errA = { response: { status: 401 }, config: { url: '/courses', headers: {} } };
  const errB = { response: { status: 401 }, config: { url: '/auth/me', headers: {} } };

  const [resA, resB] = await Promise.all([
    handler.handleUnauthorizedError(errA),
    handler.handleUnauthorizedError(errB),
  ]);

  assert.equal(refreshCalls, 1, 'concurrent 401s must coalesce into one refresh call');
  assert.equal(resA.status, 200);
  assert.equal(resB.status, 200);
  assert.deepEqual(retriedTokens, ['Bearer fresh-access', 'Bearer fresh-access']);
  assert.equal(storage.getAccessToken(), 'fresh-access');
  assert.equal(storage.getRefreshToken(), 'refresh-2');
  assert.equal(authFailures, 0);
});

test('B1: loop guards skip auth endpoints, honor _retry flag, and clear tokens on refresh failure', async (t) => {
  const { mod, tmpOut } = await loadPhase6Modules();
  t.after(() => {
    try { fs.unlinkSync(tmpOut); } catch {}
  });

  assert.equal(mod.isAuthRefreshExcludedUrl('/auth/login'), true);
  assert.equal(mod.isAuthRefreshExcludedUrl('/api/v1/auth/register'), true);
  assert.equal(mod.isAuthRefreshExcludedUrl('/auth/refresh'), true);
  assert.equal(mod.isAuthRefreshExcludedUrl('/courses/1'), false);

  const storage = createMemoryStorage({
    eduflow_token: 'old-access',
    eduflow_refresh_token: 'bad-refresh',
  });

  let refreshCalls = 0;
  let authFailures = 0;

  const handler = mod.createSingleFlightRefreshHandler({
    storage,
    requestRefresh: async () => {
      refreshCalls += 1;
      throw new Error('Refresh expired');
    },
    retryRequest: async () => ({ status: 200 }),
    onAuthFailure: () => {
      authFailures += 1;
    },
  });

  // Excluded URL must not trigger refresh
  await assert.rejects(
    () => handler.handleUnauthorizedError({ response: { status: 401 }, config: { url: '/auth/login' } })
  );
  assert.equal(refreshCalls, 0);

  // Already-retried request must not loop
  await assert.rejects(
    () => handler.handleUnauthorizedError({ response: { status: 401 }, config: { url: '/courses', _retry: true } })
  );
  assert.equal(refreshCalls, 0);

  // Refresh failure clears tokens and calls onAuthFailure once
  await assert.rejects(
    () => handler.handleUnauthorizedError({ response: { status: 401 }, config: { url: '/courses', headers: {} } })
  );
  assert.equal(refreshCalls, 1);
  assert.equal(authFailures, 1);
  assert.equal(storage.getAccessToken(), null);
  assert.equal(storage.getRefreshToken(), null);
});

test('B3: buildCertificateDisplayData uses truthful defaults without fabricated percentages', async (t) => {
  const { mod, tmpOut } = await loadPhase6Modules();
  t.after(() => {
    try { fs.unlinkSync(tmpOut); } catch {}
  });

  const unrecorded = mod.buildCertificateDisplayData({}, { full_name: 'Asha Rao', avg_attention_score: 0 }, 'Linear Algebra');
  assert.equal(unrecorded.studentName, 'Asha Rao');
  assert.equal(unrecorded.courseTitle, 'Linear Algebra');
  assert.equal(unrecorded.attentionLabel, 'Local opt-in only');
  assert.equal(unrecorded.recoveryLabel, 'Not recorded');
  assert.equal(unrecorded.certificateCode, 'Pending verification');

  const verified = mod.buildCertificateDisplayData(
    {
      student_name: 'Asha Rao',
      course_title: 'Linear Algebra',
      avg_attention_score: 84.56,
      adaptive_recovery_rate: 75,
      certificate_code: 'CERT-2026-XYZ',
    },
    null
  );
  assert.equal(verified.attentionLabel, '84.6% Verified');
  assert.equal(verified.recoveryLabel, '75% Verified');
  assert.equal(verified.certificateCode, 'CERT-2026-XYZ');
});

test('B4: deriveModuleStartOffset derives offsets only from explicit metadata and defaults safely to 0', async (t) => {
  const { mod, tmpOut } = await loadPhase6Modules();
  t.after(() => {
    try { fs.unlinkSync(tmpOut); } catch {}
  });

  assert.equal(mod.deriveModuleStartOffset(null), 0);
  assert.equal(mod.deriveModuleStartOffset({ duration_minutes: 25 }), 0);
  assert.equal(mod.deriveModuleStartOffset({ timestamp_seconds: -10 }), 0);
  assert.equal(mod.deriveModuleStartOffset({ timestamp_seconds: 125.9 }), 125);
  assert.equal(mod.deriveModuleStartOffset({ start_time: 300 }), 300);
  assert.equal(mod.deriveModuleStartOffset({ start_time_seconds: 42 }), 42);

  const urlZero = mod.getYouTubeEmbedUrl('https://www.youtube.com/watch?v=8hly31xKli0', 0);
  assert.ok(urlZero && !urlZero.includes('start='));

  const urlSeek = mod.getYouTubeWatchUrl('https://www.youtube.com/watch?v=8hly31xKli0', 125);
  assert.equal(urlSeek, 'https://www.youtube.com/watch?v=8hly31xKli0&t=125s');
});
