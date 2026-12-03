import { test, expect } from '@playwright/test';
import { installMockApi, mockWebcam, seedAuthenticatedSession } from './helpers/mockApi';

test.describe('Expanded Shadow Challengers (Candidate C v2a & Candidate E Smooth Ord)', () => {
  test.beforeEach(async ({ page }) => {
    await mockWebcam(page, 'unavailable');
    await installMockApi(page, 'student');
    await seedAuthenticatedSession(page, 'student');
  });

  test('serves expanded bundles (HTTP 200, shadow_only), runs sustained 50-frame browser inference, and avoids adaptive side-effects', async ({ page }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto('/course/1');
    await expect(page).toHaveURL(/\/course\/1/);
    await page.getByRole('button', { name: /interactive video player/i }).click();
    await expect(page.getByText('Binary Search Fundamentals').first()).toBeVisible({ timeout: 15_000 });

    const result = await page.evaluate(async () => {
      const [cRes, eRes, cMod, eMod] = await Promise.all([
        fetch('/models/candidate_c_v2a_expanded_v1_bundle.json', { cache: 'no-store' }),
        fetch('/models/candidate_e_smooth_ord_expanded_v1_bundle.json', { cache: 'no-store' }),
        import('/src/services/candidateCExpandedService.ts'),
        import('/src/services/candidateEExpandedService.ts'),
      ]);

      if (!cRes.ok) throw new Error(`Candidate C bundle HTTP ${cRes.status}`);
      if (!eRes.ok) throw new Error(`Candidate E bundle HTTP ${eRes.status}`);

      const cBundle = await cRes.json();
      const eBundle = await eRes.json();

      const cSvc = new cMod.CandidateCService(cMod.CANDIDATE_C_EXPANDED_BUNDLE_URL);
      const eSvc = new eMod.CandidateEService(eMod.CANDIDATE_E_EXPANDED_BUNDLE_URL);

      const cInit = cSvc.initializeFromBundle(cBundle);
      const eInit = eSvc.initializeFromBundle(eBundle);
      if (!cInit || !eInit) throw new Error(`Init failed: c=${cInit}, e=${eInit}`);

      // 1. NO_FACE check
      cSvc.pushFrame({ embedding: null, mpFeatures: new Float32Array(12), faceDetected: false, timestampMs: 1000 });
      eSvc.pushFrame({ embedding: null, mpFeatures: new Float32Array(12), faceDetected: false, timestampMs: 1000 });
      const cNoFace = cSvc.inferWindow(1000).status;
      const eNoFace = eSvc.inferWindow(1000).status;

      // 2. INSUFFICIENT_DATA check (5 valid frames)
      const emb = new Float32Array(1280).fill(0.015);
      const mp = new Float32Array([0.32, 0, 0.12, 0, 0.16, 0, 1.5, 68.0, -0.5, 0, 1.0, 0]);
      for (let i = 1; i <= 5; i += 1) {
        cSvc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 2000 + i * 250 });
        eSvc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: 2000 + i * 250 });
      }
      const cInsuff = cSvc.inferWindow(3500).status;
      const eInsuff = eSvc.inferWindow(3500).status;

      // 3. resetWindow() check
      cSvc.resetWindow();
      eSvc.resetWindow();
      const cAfterReset = cSvc.getStatus();
      const eAfterReset = eSvc.getStatus();

      // 4. Full 50-frame window + sustained latency benchmark
      for (let i = 0; i < 50; i += 1) {
        const ts = 10_000 + i * 250;
        cSvc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: ts });
        eSvc.pushFrame({ embedding: emb, mpFeatures: mp, faceDetected: true, timestampMs: ts });
      }

      const cLatencies: number[] = [];
      const eLatencies: number[] = [];
      let cLatest = null;
      let eLatest = null;
      for (let i = 0; i < 30; i += 1) {
        cLatest = cSvc.inferWindow(23_000 + i * 200);
        eLatest = eSvc.inferWindow(23_000 + i * 200);
        cLatencies.push(cLatest.latency_ms);
        eLatencies.push(eLatest.latency_ms);
      }
      cLatencies.sort((a, b) => a - b);
      eLatencies.sort((a, b) => a - b);

      cSvc.dispose();
      eSvc.dispose();

      return {
        cHttpStatus: cRes.status,
        eHttpStatus: eRes.status,
        cShadowOnly: cBundle.manifest?.shadow_only,
        eShadowOnly: eBundle.manifest?.shadow_only,
        cNoFace,
        eNoFace,
        cInsuff,
        eInsuff,
        cAfterReset,
        eAfterReset,
        cStatus: cLatest?.status,
        eStatus: eLatest?.status,
        eShadowFlag: eLatest?.shadowOnly,
        cCalibration: cLatest?.calibration_status,
        eCalibration: eLatest?.calibration_status,
        cP95: cLatencies[Math.floor(cLatencies.length * 0.95)],
        eP95: eLatencies[Math.floor(eLatencies.length * 0.95)],
        cDisposedStatus: cSvc.getStatus(),
        eDisposedStatus: eSvc.getStatus(),
      };
    });

    expect(result.cHttpStatus).toBe(200);
    expect(result.eHttpStatus).toBe(200);
    expect(result.cShadowOnly).toBe(true);
    expect(result.eShadowOnly).toBe(true);
    expect(result.cNoFace).toBe('NO_FACE');
    expect(result.eNoFace).toBe('NO_FACE');
    expect(result.cInsuff).toBe('INSUFFICIENT_DATA');
    expect(result.eInsuff).toBe('INSUFFICIENT_DATA');
    expect(result.cAfterReset).toBe('INSUFFICIENT_DATA');
    expect(result.eAfterReset).toBe('INSUFFICIENT_DATA');
    expect(result.cStatus).toBe('SUCCESS');
    expect(result.eStatus).toBe('SUCCESS');
    expect(result.eShadowFlag).toBe(true);
    expect(result.cCalibration).toBe('UNCALIBRATED_INDEPENDENT');
    expect(result.eCalibration).toBe('ORDINAL_UNCERTAIN_SHADOW');
    expect(result.cP95).toBeLessThan(20);
    expect(result.eP95).toBeLessThan(20);
    expect(result.cDisposedStatus).toBe('UNINITIALIZED');
    expect(result.eDisposedStatus).toBe('UNINITIALIZED');

    await expect(page.getByText(/Optional Adaptive Check-In/i)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
