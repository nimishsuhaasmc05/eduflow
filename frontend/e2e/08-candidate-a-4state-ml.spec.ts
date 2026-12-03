import { test, expect } from '@playwright/test';
import { installMockApi, mockWebcam, seedAuthenticatedSession } from './helpers/mockApi';

test.describe('Candidate A 4-State ML Browser Validation', () => {
  test.beforeEach(async ({ page }) => {
    await mockWebcam(page, 'unavailable');
    await installMockApi(page, 'student');
    await seedAuthenticatedSession(page, 'student');
  });

  test('serves candidate_a_4state_bundle.json (HTTP 200), runs sustained browser inference, and keeps HUD signals distinct', async ({ page }) => {
    const pageErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message));

    await page.goto('/course/1');
    await expect(page).toHaveURL(/\/course\/1/);
    await page.getByRole('button', { name: /interactive video player/i }).click();
    await expect(page.getByText('Binary Search Fundamentals').first()).toBeVisible({ timeout: 15_000 });

    // Open Telemetry drawer in compact HUD to inspect ML Shadow Inference breakdown
    const expandBtn = page.getByRole('button', { name: /Telemetry/i }).first();
    await expect(expandBtn).toBeVisible({ timeout: 10_000 });
    await expandBtn.click();

    await expect(page.getByText(/Active Telemetry: Rule-Based/i).first()).toBeVisible();
    await expect(page.getByText(/Candidate A \(4-State XGBoost Shadow\)/i).first()).toBeVisible();
    await expect(page.getByText(/EfficientNet-B0 \(AffectNet Expression Shadow\)/i).first()).toBeVisible();
    await expect(page.getByText(/Candidate B \(G-Raw Boredom ONNX Shadow\)/i).first()).toBeVisible();

    // Verify /models/candidate_a_4state_bundle.json loads HTTP 200 and executes sustained inference in-browser
    const perfResult = await page.evaluate(async () => {
      const res = await fetch('/models/candidate_a_4state_bundle.json', { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const bundle = await res.json();

      const { CandidateAService } = await import('/src/services/candidateAService.ts');
      const svc = new CandidateAService();
      const ok = svc.initializeFromBundle(bundle);
      if (!ok) throw new Error('Failed to initialize CandidateAService from bundle');

      const sample = bundle.reference_samples[0];
      const latencies: number[] = [];
      let latest = null;
      for (let i = 0; i < 60; i += 1) {
        latest = svc.predictFromRawVector(sample.raw_features, Date.now() + i * 100, 30, 10);
        latencies.push(latest.latency_ms);
      }
      latencies.sort((a, b) => a - b);
      const p50 = latencies[Math.floor(latencies.length * 0.5)];
      const p95 = latencies[Math.floor(latencies.length * 0.95)];
      svc.dispose();

      return {
        httpStatus: res.status,
        featureCount: bundle.features.length,
        targets: bundle.targets,
        status: latest?.status,
        calibrationStatus: latest?.calibration_status,
        hasDominantState: latest ? 'dominant_state' in latest : true,
        p50,
        p95,
      };
    });

    expect(perfResult.httpStatus).toBe(200);
    expect(perfResult.featureCount).toBe(13);
    expect(perfResult.targets).toEqual(['Engagement', 'Boredom', 'Confusion', 'Frustration']);
    expect(perfResult.status).toBe('SUCCESS');
    expect(perfResult.calibrationStatus).toBe('UNCALIBRATED_INDEPENDENT');
    expect(perfResult.hasDominantState).toBe(false);
    expect(perfResult.p95).toBeLessThan(20);

    // Ensure no adaptive check-in modal was auto-triggered by Candidate A
    await expect(page.getByText(/Optional Adaptive Check-In/i)).toHaveCount(0);
    expect(pageErrors).toEqual([]);
  });
});
