import { test, expect } from '@playwright/test';
import { installMockApi } from './helpers/mockApi';

const VIEWPORTS = {
  desktop: { width: 1280, height: 800 },
  mobile: { width: 390, height: 844 },
} as const;

test.describe('ONNX Runtime WASM Loading & Login Warm Editorial Theme', () => {
  test('B1: ONNX Runtime WASM loads with HTTP 200 and runs real inference without Vite public/ import errors', async ({ page }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    const wasmResponses: Array<{ url: string; status: number; contentType: string }> = [];

    page.on('pageerror', (err) => {
      pageErrors.push(err.message || String(err));
    });

    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    page.on('response', (res) => {
      const url = res.url();
      if (url.includes('/wasm/')) {
        wasmResponses.push({
          url,
          status: res.status(),
          contentType: res.headers()['content-type'] || '',
        });
      }
    });

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await installMockApi(page, 'student');
    await page.goto('/');
    await expect(page.getByText(/EduFlow/i).first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('vite-error-overlay')).toHaveCount(0);

    const inferenceOutcome = await page.evaluate(async () => {
      const [{ affectNetService }, { candidateBService }] = await Promise.all([
        import('/src/services/affectNetService.ts'),
        import('/src/services/candidateBService.ts'),
      ]);

      const affectReady = await affectNetService.initialize();
      const candReady = await candidateBService.initialize();

      const dummyEmb = new Float32Array(1280).fill(0.01);
      const dummyMp = new Float32Array(12).fill(0.1);
      for (let i = 0; i < 12; i++) {
        candidateBService.pushFrame({
          embedding: dummyEmb,
          mpFeatures: dummyMp,
          faceDetected: true,
          timestamp: Date.now() + i * 200,
          forceSample: true,
        });
      }

      const prediction = await candidateBService.inferWindow();

      await affectNetService.dispose();
      await candidateBService.dispose();

      return { affectReady, candReady, prediction };
    });

    expect(inferenceOutcome.affectReady).toBe(true);
    expect(inferenceOutcome.candReady).toBe(true);
    expect(inferenceOutcome.prediction.status).toBe('SUCCESS');
    expect(typeof inferenceOutcome.prediction.probability).toBe('number');
    expect(Number.isFinite(inferenceOutcome.prediction.probability)).toBe(true);

    const mjsOk = wasmResponses.some(
      (r) => r.url.includes('.mjs') && r.status === 200 && r.contentType.includes('javascript')
    );
    const wasmOk = wasmResponses.some(
      (r) => r.url.includes('.wasm') && r.status === 200 && r.contentType.includes('wasm')
    );
    expect(mjsOk, `Expected /wasm/*.mjs HTTP 200, got: ${JSON.stringify(wasmResponses)}`).toBe(true);
    expect(wasmOk, `Expected /wasm/*.wasm HTTP 200, got: ${JSON.stringify(wasmResponses)}`).toBe(true);

    await expect(page.locator('vite-error-overlay')).toHaveCount(0);
    expect(pageErrors).toEqual([]);
    expect(
      consoleErrors.filter((e) => e.includes('Failed to load url /wasm/') || e.includes('public/')),
      `Unexpected Vite WASM console errors: ${JSON.stringify(consoleErrors)}`
    ).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });

  test('B2: Login page uses Warm Editorial palette across Desktop & Mobile and supports full sign-in flow', async ({ page }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on('pageerror', (err) => pageErrors.push(err.message || String(err)));
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });

    await installMockApi(page, 'student');

    for (const [label, viewport] of Object.entries(VIEWPORTS)) {
      await page.setViewportSize(viewport);
      await page.goto('/login');
      await expect(page).toHaveTitle(/EduFlow \| Sign In/i);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        innerWidth: window.innerWidth,
      }));
      expect(
        overflow.scrollWidth,
        `Login (${label}) horizontal overflow`
      ).toBeLessThanOrEqual(overflow.innerWidth + 2);

      // Ensure no cyan/blue/slate classes or colors remain in Login markup
      const themeAudit = await page.evaluate(() => {
        const html = document.body.innerHTML;
        const forbiddenTokens = ['#0EA5E9', '#38BDF8', '#22D3EE', '#0284C7', 'bg-slate-', 'text-slate-', 'border-slate-', 'bg-sky-'];
        const foundTokens = forbiddenTokens.filter((t) => html.toLowerCase().includes(t.toLowerCase()));

        const rootEl = document.body.firstElementChild?.firstElementChild as HTMLElement | null;
        const submitBtn = document.querySelector('button[type="submit"]') as HTMLElement | null;
        return {
          foundTokens,
          rootBg: rootEl ? getComputedStyle(rootEl).backgroundColor : '',
          submitBg: submitBtn ? getComputedStyle(submitBtn).backgroundColor : '',
        };
      });

      expect(
        themeAudit.foundTokens,
        `Login (${label}) still contains forbidden cyan/slate tokens`
      ).toEqual([]);
      // Light mode Warm Editorial canvas (#EFE3D0 -> rgb(239, 227, 208)) and forest button (#253B35 -> rgb(37, 59, 53))
      expect(themeAudit.rootBg).toBe('rgb(239, 227, 208)');
      expect(themeAudit.submitBg).toBe('rgb(37, 59, 53)');
    }

    // Desktop interactions: role quick-fill, password visibility, forgot password modal, privacy notice, login
    await page.setViewportSize(VIEWPORTS.desktop);
    await page.goto('/login');

    await expect(
      page.getByText(/Raw video feeds remain strictly on your local browser\. No video pixels are ever stored or transmitted\./i)
    ).toBeVisible();

    await page.getByRole('tab', { name: 'Teacher' }).click();
    await expect(page.locator('#login-identifier')).toHaveValue('teacher@eduflow.ai');

    await page.getByRole('tab', { name: 'Admin' }).click();
    await expect(page.locator('#login-identifier')).toHaveValue('admin@eduflow.ai');

    await page.getByRole('tab', { name: 'Student' }).click();
    await expect(page.locator('#login-identifier')).toHaveValue('student@eduflow.ai');

    await page.getByRole('button', { name: /show password/i }).click();
    await expect(page.locator('#login-password')).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: /hide password/i }).click();
    await expect(page.locator('#login-password')).toHaveAttribute('type', 'password');

    await page.getByRole('button', { name: /forgot password\?/i }).click();
    await expect(page.getByRole('heading', { name: /reset your password/i })).toBeVisible();
    await page.getByRole('button', { name: /close password reset modal/i }).click();
    await expect(page.getByRole('heading', { name: /reset your password/i })).toHaveCount(0);

    await page.getByRole('button', { name: /sign in as student/i }).click();
    await page.waitForURL(/\/dashboard/);

    expect(pageErrors).toEqual([]);
    expect(consoleErrors).toEqual([]);
  });
});
